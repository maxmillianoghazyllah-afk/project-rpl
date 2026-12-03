import { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';

const JWT_SECRET = process.env.JWT_SECRET || 'kantin-secret-token-key-2026';

export interface AuthUser {
  id: number;
  email: string;
  role: 'CUSTOMER' | 'SELLER';
  name: string;
}

export interface AuthenticatedRequest extends Request {
  user?: AuthUser;
}

export const authenticate = (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  const headerUserId = req.headers['x-user-id'];
  const headerUserRole = req.headers['x-user-role'];
  const parsedHeaderId = headerUserId ? parseInt(String(headerUserId), 10) : NaN;

  // 1. Prioritize Bearer JWT verification when Authorization header is provided
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const token = authHeader.split(' ')[1];
    try {
      const decoded = jwt.verify(token, JWT_SECRET) as AuthUser;
      req.user = decoded;
      return next();
    } catch {
      // Reject tampered or expired JWT tokens explicitly instead of silently downgrading
      return res.status(401).json({ message: 'Token tidak valid atau telah kedaluwarsa' });
    }
  }

  // 2. Demo role header fallback (only when no Bearer token is presented)
  if (headerUserRole) {
    const normalizedRole = String(headerUserRole).trim().toUpperCase();
    if (normalizedRole === 'SELLER') {
      req.user = {
        id: !isNaN(parsedHeaderId) && parsedHeaderId > 0 ? parsedHeaderId : 2,
        email: 'kantin@kampus.ac.id',
        role: 'SELLER',
        name: 'Ibu Kantin Berkah',
      };
      return next();
    }
    if (normalizedRole === 'CUSTOMER') {
      req.user = {
        id: !isNaN(parsedHeaderId) && parsedHeaderId > 0 ? parsedHeaderId : 1,
        email: 'mahasiswa@kampus.ac.id',
        role: 'CUSTOMER',
        name: 'Mahasiswa',
      };
      return next();
    }
  }

  // Optional: pass through without blocking if route is public or has optional auth
  next();
};

export const requireAuth = (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  if (!req.user) {
    return res.status(401).json({ message: 'Harap masuk ke akun terlebih dahulu' });
  }
  next();
};

export const requireSeller = (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  if (!req.user || req.user.role !== 'SELLER') {
    return res.status(403).json({ message: 'Akses ditolak: Hanya penjual yang diizinkan' });
  }
  next();
};
