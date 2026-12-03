import { Request, Response } from 'express';
import { prisma } from '../lib/prisma';
import { AuthenticatedRequest } from '../middleware/auth';
import {
  isValidQueueTransition,
  mapQueueStatusToOrderStatus,
  estimateQueueWaitMinutes,
  QueueStatus,
} from '../services/queue.service';

export const getQueue = async (req: Request, res: Response) => {
  try {
    const queues = await prisma.queue.findMany({
      include: {
        order: {
          include: {
            user: { select: { id: true, name: true } },
            items: { include: { menu: true } },
          },
        },
      },
      orderBy: { createdAt: 'asc' },
    });

    const currentInProgress = (queues as any[]).find((q: any) => q.status === 'IN_PROGRESS');
    const lastReady = (queues as any[]).filter((q: any) => q.status === 'READY').pop();
    const totalWaiting = (queues as any[]).filter((q: any) => q.status === 'WAITING').length;
    const totalInProgress = (queues as any[]).filter((q: any) => q.status === 'IN_PROGRESS').length;
    const totalReady = (queues as any[]).filter((q: any) => q.status === 'READY').length;

    return res.json({
      queues,
      currentProcessingNumber: currentInProgress ? currentInProgress.queueNumber : (lastReady ? lastReady.queueNumber : '-'),
      totalWaiting,
      totalInProgress,
      totalReady,
      estimatedWaitMinutes: estimateQueueWaitMinutes(totalWaiting, totalInProgress),
    });
  } catch (error: any) {
    return res.status(500).json({ message: 'Gagal mengambil data antrean', error: error.message });
  }
};

export const updateQueueStatus = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const id = parseInt(String(req.params.id), 10);
    if (isNaN(id)) {
      return res.status(400).json({ message: 'ID antrean tidak valid' });
    }

    const { status } = req.body;
    const validStatuses: QueueStatus[] = ['WAITING', 'IN_PROGRESS', 'READY', 'COMPLETED'];

    if (!status || !validStatuses.includes(status)) {
      return res.status(400).json({ message: `Status antrean tidak valid. Pilihan: ${validStatuses.join(', ')}` });
    }

    const currentQueue = await prisma.queue.findUnique({ where: { id } });
    if (!currentQueue) {
      return res.status(404).json({ message: 'Antrean tidak ditemukan' });
    }

    // Validasi alur transisi menggunakan Queue Service
    if (!isValidQueueTransition(currentQueue.status as QueueStatus, status as QueueStatus)) {
      return res.status(400).json({
        message: `Transisi status antrean dari "${currentQueue.status}" ke "${status}" tidak diizinkan`,
      });
    }

    const updatedQueue = await prisma.$transaction(async (tx: any) => {
      const queue = await tx.queue.update({
        where: { id },
        data: { status },
      });

      const orderStatus = mapQueueStatusToOrderStatus(status as QueueStatus);
      await tx.order.update({
        where: { id: queue.orderId },
        data: { status: orderStatus },
      });

      return queue;
    });

    return res.json({
      message: 'Status antrean berhasil diperbarui',
      queue: updatedQueue,
    });
  } catch (error: any) {
    return res.status(500).json({ message: 'Gagal memperbarui status antrean', error: error.message });
  }
};
