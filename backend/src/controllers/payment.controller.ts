import { Response } from 'express';
import { prisma } from '../lib/prisma';
import { AuthenticatedRequest } from '../middleware/auth';
import { canTransitionPaymentStatus, PaymentStatus } from '../services/payment.service';
import { formatQueueNumber, getNextQueueSequence } from '../services/queue.service';

export const confirmPayment = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const orderId = parseInt(String(req.params.id), 10);
    if (isNaN(orderId)) {
      return res.status(400).json({ message: 'ID pesanan tidak valid' });
    }

    const { proofUrl } = req.body;

    const payment = await prisma.payment.findUnique({
      where: { orderId },
      include: { order: true },
    });

    if (!payment) {
      return res.status(404).json({ message: 'Data pembayaran untuk pesanan ini tidak ditemukan' });
    }

    if (payment.status === 'PAID') {
      return res.status(400).json({ message: 'Pembayaran ini sudah dikonfirmasi dan disetujui sebelumnya' });
    }

    if (payment.status === 'REJECTED' || payment.status === 'CANCELLED' || payment.order.status === 'CANCELLED') {
      return res.status(400).json({
        message: 'Pesanan atau pembayaran telah dibatalkan/ditolak dan tidak dapat dikonfirmasi lagi',
      });
    }

    if (req.user && req.user.role !== 'SELLER' && payment.order.userId !== req.user.id) {
      return res.status(403).json({ message: 'Akses ditolak: Anda tidak berhak mengonfirmasi pesanan ini' });
    }

    const updatedPayment = await prisma.payment.update({
      where: { orderId },
      data: {
        proofUrl: proofUrl || 'https://via.placeholder.com/400x600.png?text=Bukti+Transfer+QRIS',
        status: 'PENDING',
      },
      include: { order: true },
    });

    return res.json({
      message: 'Konfirmasi pembayaran berhasil dikirim. Menunggu verifikasi dari penjual kantin.',
      payment: updatedPayment,
    });
  } catch (error: any) {
    return res.status(500).json({ message: 'Gagal mengirim konfirmasi pembayaran', error: error.message });
  }
};

export const decidePayment = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const orderId = parseInt(String(req.params.id), 10);
    if (isNaN(orderId)) {
      return res.status(400).json({ message: 'ID pesanan tidak valid' });
    }

    const { action } = req.body; // 'APPROVE' or 'REJECT'
    if (action !== 'APPROVE' && action !== 'REJECT') {
      return res.status(400).json({ message: 'Aksi harus berupa APPROVE atau REJECT' });
    }

    const targetPaymentStatus: PaymentStatus = action === 'APPROVE' ? 'PAID' : 'REJECTED';
    const sellerId = req.user?.id || 2;

    const result = await prisma.$transaction(async (tx: any) => {
      const order = await tx.order.findUnique({
        where: { id: orderId },
        include: { payment: true, queue: true },
      });

      if (!order) {
        throw new Error('Pesanan tidak ditemukan');
      }

      if (!order.payment) {
        throw new Error('Data pembayaran untuk pesanan ini tidak ditemukan');
      }

      // Validasi transisi status pembayaran menggunakan Payment Service
      const currentStatus = order.payment.status as PaymentStatus;
      if (!canTransitionPaymentStatus(currentStatus, targetPaymentStatus)) {
        throw new Error(`Tidak dapat mengubah status pembayaran dari ${currentStatus} ke ${targetPaymentStatus}`);
      }

      if (action === 'APPROVE') {
        const updatedPayment = await tx.payment.update({
          where: { orderId },
          data: {
            status: 'PAID',
            confirmedBy: sellerId,
          },
        });

        const updatedOrder = await tx.order.update({
          where: { id: orderId },
          data: { status: 'CONFIRMED' },
        });

        let queue = order.queue;
        if (!queue) {
          const existingQueues = await tx.queue.findMany({ select: { queueNumber: true } });
          const nextSequence = getNextQueueSequence(existingQueues.map((q: any) => q.queueNumber));
          const queueNumber = formatQueueNumber(nextSequence);

          queue = await tx.queue.create({
            data: {
              orderId,
              queueNumber,
              status: 'WAITING',
            },
          });
        }

        return { order: updatedOrder, payment: updatedPayment, queue };
      } else {
        const updatedPayment = await tx.payment.update({
          where: { orderId },
          data: {
            status: 'REJECTED',
            confirmedBy: sellerId,
          },
        });

        const updatedOrder = await tx.order.update({
          where: { id: orderId },
          data: { status: 'CANCELLED' },
        });

        return { order: updatedOrder, payment: updatedPayment, queue: null };
      }
    });

    const isApproved = action === 'APPROVE';
    return res.json({
      message: isApproved
        ? `Pembayaran disetujui! Nomor antrean pesanan: ${result.queue?.queueNumber}`
        : 'Pembayaran ditolak dan pesanan telah dibatalkan',
      data: result,
    });
  } catch (error: any) {
    return res.status(400).json({ message: error.message || 'Gagal memproses keputusan pembayaran' });
  }
};
