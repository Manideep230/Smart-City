import { io } from 'socket.io-client';

let apiURL = import.meta.env.VITE_API_URL || 'http://localhost:5000';
if (apiURL && !apiURL.startsWith('http://') && !apiURL.startsWith('https://')) {
  apiURL = `https://${apiURL}`;
}
const SOCKET_URL = apiURL;

let socket = null;

export const connectSocket = () => {
  if (!socket) {
    socket = io(SOCKET_URL, { transports: ['websocket', 'polling'] });
    socket.on('connect', () => console.log('Socket.IO connected'));
    socket.on('disconnect', () => console.log('Socket.IO disconnected'));
  }
  return socket;
};

export const getSocket = () => socket;

export const disconnectSocket = () => {
  if (socket) { socket.disconnect(); socket = null; }
};

export default { connectSocket, getSocket, disconnectSocket };
