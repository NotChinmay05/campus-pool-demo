import { io, type Socket } from 'socket.io-client';
import { API_BASE, getToken } from './api';

let socket: Socket | null = null;

export function getSocket(): Socket {
  const token = getToken();
  if (!token) throw new Error('No admin session');
  if (socket) {
    socket.auth = { token };
    if (!socket.connected) socket.connect();
    return socket;
  }
  socket = io(API_BASE || window.location.origin, {
    path: '/socket.io',
    auth: { token },
    transports: ['websocket', 'polling'],
  });
  socket.on('connect', () => {
    socket?.emit('subscribe', { channel: 'admin:live' });
    socket?.emit('subscribe', { channel: 'admin:queue' });
  });
  return socket;
}

export function closeSocket(): void {
  socket?.disconnect();
  socket = null;
}
