import { Server as HttpServer } from 'http';
import { Server, Socket } from 'socket.io';
import jwt from 'jsonwebtoken';
import { config } from '../utils/config';
import { AuthUser } from '../types';

let io: Server;

export function initSocket(httpServer: HttpServer) {
  io = new Server(httpServer, {
    cors: {
      origin: '*',
      methods: ['GET', 'POST'],
    },
  });

  // Auth middleware for socket connections
  io.use((socket, next) => {
    const token = socket.handshake.auth.token;
    if (!token) return next(new Error('Authentication required'));

    try {
      const user = jwt.verify(token, config.jwt.secret) as AuthUser;
      (socket as any).user = user;
      next();
    } catch {
      next(new Error('Invalid token'));
    }
  });

  io.on('connection', (socket: Socket) => {
    const user = (socket as any).user as AuthUser;
    console.log(`Socket connected: ${user.username} (${user.role}) at branch ${user.branchId}`);

    // Join branch room for branch-specific events
    socket.join(`branch:${user.branchId}`);

    // Join role-specific room
    socket.join(`role:${user.role}:${user.branchId}`);

    socket.on('disconnect', () => {
      console.log(`Socket disconnected: ${user.username}`);
    });
  });

  return io;
}

export function getIO(): Server {
  if (!io) throw new Error('Socket.IO not initialized');
  return io;
}

/** Notify OTC terminals in a branch about a new dispense order */
export function notifyDispenseToOTC(branchId: string, order: any) {
  if (!io) return;
  io.to(`branch:${branchId}`).emit('dispense:new', order);
}

/** Notify all terminals in a branch that a dispense order was completed */
export function notifyDispenseCompleted(branchId: string, orderId: string) {
  if (!io) return;
  io.to(`branch:${branchId}`).emit('dispense:completed', { orderId });
}

/** Notify all terminals in a branch that a dispense order was cancelled */
export function notifyDispenseCancelled(branchId: string, orderId: string) {
  if (!io) return;
  io.to(`branch:${branchId}`).emit('dispense:cancelled', { orderId });
}

/** Notify about stock changes */
export function notifyStockUpdate(branchId: string, productId: string) {
  if (!io) return;
  io.to(`branch:${branchId}`).emit('stock:updated', { productId });
}
