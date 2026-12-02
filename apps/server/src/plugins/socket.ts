import fp from 'fastify-plugin';
import { Server as SocketServer, type Socket } from 'socket.io';
import type { FastifyRequest } from 'fastify';
import { env } from '../config.js';
import { SubscribeMessageSchema, LocationUpdateMessageSchema } from '@campus-pool/shared';
import { handleRealtimeLocation } from '../realtime/locationHandler.js';

declare module 'fastify' {
  interface FastifyInstance {
    emitEvent: (room: string, event: string, payload: Record<string, unknown>) => void;
  }
}

export default fp(async (app) => {
  const io = new SocketServer(app.server, {
    cors: { origin: true, credentials: true },
    path: '/socket.io',
  });

  let seq = 0;
  app.decorate('io', io);
  app.decorate('emitEvent', (room: string, event: string, payload: Record<string, unknown>) => {
    seq += 1;
    io.to(room).emit(event, {
      ...payload,
      event,
      seq,
      ts: new Date().toISOString(),
    });
  });

  io.use(async (socket, next) => {
    try {
      const token =
        (socket.handshake.auth?.token as string | undefined) ??
        (socket.handshake.query?.token as string | undefined);
      if (!token) return next(new Error('unauthenticated'));
      const payload = app.jwt.verify<{
        sub: string;
        kind: 'user' | 'admin';
        role?: string;
        email?: string;
        name?: string;
      }>(token);
      socket.data.auth = payload;
      next();
    } catch {
      next(new Error('unauthenticated'));
    }
  });

  io.on('connection', (socket: Socket) => {
    const auth = socket.data.auth as {
      sub: string;
      kind: 'user' | 'admin';
      role?: string;
    };
    // The spec uses `user:{id}` rooms while the module emitters use the
    // slash form for the other channels. Join both so every emitter works.
    if (auth.kind === 'user') {
      socket.join(`user:${auth.sub}`);
      socket.join(`user/${auth.sub}`);
    }
    if (auth.kind === 'admin') {
      socket.join('admin:live');
      socket.join('admin:queue');
    }

    socket.on('subscribe', async (raw: unknown) => {
      const parsed = SubscribeMessageSchema.safeParse(raw);
      if (!parsed.success) return;
      const channel = parsed.data.channel;
      if (await canJoin(app, auth, channel)) {
        socket.join(channel);
      } else {
        socket.emit('error', { code: 'FORBIDDEN', message: 'Cannot subscribe to channel' });
      }
    });

    socket.on('unsubscribe', (raw: unknown) => {
      const parsed = SubscribeMessageSchema.safeParse(raw);
      if (parsed.success) socket.leave(parsed.data.channel);
    });

    socket.on('location.update', async (raw: unknown) => {
      if (auth.kind !== 'user') return;
      const parsed = LocationUpdateMessageSchema.safeParse(raw);
      if (!parsed.success) return;
      try {
        await handleRealtimeLocation(app, auth.sub, parsed.data);
      } catch (err) {
        app.log.warn({ err }, 'location.update failed');
      }
    });

    socket.on('presence.ping', () => {
      socket.emit('presence.pong', { ts: new Date().toISOString() });
    });
  });

  app.addHook('onClose', async () => {
    io.close();
  });
});

async function canJoin(
  app: import('fastify').FastifyInstance,
  auth: { sub: string; kind: 'user' | 'admin'; role?: string },
  channel: string,
): Promise<boolean> {
  if (channel.startsWith('user/') || channel.startsWith('user:')) {
    return auth.kind === 'user' && channel.endsWith(auth.sub);
  }
  if (channel === 'admin:live' || channel === 'admin:queue') return auth.kind === 'admin';
  if (auth.kind === 'admin') return true;

  const [kind, id] = channel.split('/');
  if (!id) return false;
  if (kind === 'offer') {
    const offer = await app.prisma.rideOffer.findUnique({ where: { id }, select: { riderId: true } });
    return offer?.riderId === auth.sub;
  }
  if (kind === 'request') {
    const request = await app.prisma.rideRequest.findUnique({
      where: { id },
      select: { passengerId: true },
    });
    return request?.passengerId === auth.sub;
  }
  if (kind === 'ride') {
    const ride = await app.prisma.ride.findUnique({
      where: { id },
      select: { passengerId: true, riderId: true, state: true },
    });
    return !!ride && (ride.passengerId === auth.sub || ride.riderId === auth.sub);
  }
  return false;
}
