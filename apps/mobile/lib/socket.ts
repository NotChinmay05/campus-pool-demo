import { io, type Socket } from 'socket.io-client';
import { getAccessToken } from './api';
import { socketUrl } from './config';

let socket: Socket | null = null;
let activeToken: string | null = null;

export function getSocket(): Socket | null {
  const token = getAccessToken();
  if (!token) return null;
  if (socket && activeToken === token) {
    if (!socket.connected) socket.connect();
    return socket;
  }
  if (socket) socket.disconnect();
  activeToken = token;
  socket = io(socketUrl, {
    path: '/socket.io',
    transports: ['websocket', 'polling'],
    auth: { token },
    reconnection: true,
    reconnectionAttempts: Infinity,
    reconnectionDelay: 1000,
  });
  return socket;
}

export function disconnectSocket(): void {
  socket?.disconnect();
  socket = null;
  activeToken = null;
}

export function subscribe(channel: string): void {
  getSocket()?.emit('subscribe', { channel });
}

export function unsubscribe(channel: string): void {
  getSocket()?.emit('unsubscribe', { channel });
}
