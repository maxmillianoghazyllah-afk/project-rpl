import { Request, Response } from 'express';
import { prisma } from '../lib/prisma';
import {
  validateMenuData,
  determineMenuDeletionStrategy,
  getRegisteredCategories,
  registerCategory,
  unregisterCategory,
} from '../services/menu.service';

export const getMenus = async (req: Request, res: Response) => {
  try {
    const { category, availableOnly } = req.query;

    const where: any = {};
    if (category && typeof category === 'string' && category !== 'Semua') {
      if (category === 'Lainnya') {
        where.category = { notIn: ['Makanan', 'Minuman', 'makanan', 'minuman'] };
      } else {
        where.category = category;
      }
    }
    if (availableOnly === 'true') {
      where.isAvailable = true;
    }

    const menus = await prisma.menu.findMany({
      where,
      orderBy: { createdAt: 'desc' },
    });

    return res.json({ menus });
  } catch (error: any) {
    return res.status(500).json({ message: 'Gagal mengambil daftar menu', error: error.message });
  }
};

export const getMenuById = async (req: Request, res: Response) => {
  try {
    const id = parseInt(String(req.params.id), 10);
    if (isNaN(id)) {
      return res.status(400).json({ message: 'ID menu tidak valid' });
    }

    const menu = await prisma.menu.findUnique({ where: { id } });
    if (!menu) {
      return res.status(404).json({ message: 'Menu tidak ditemukan' });
    }

    return res.json({ menu });
  } catch (error: any) {
    return res.status(500).json({ message: 'Gagal mengambil detail menu', error: error.message });
  }
};

export const createMenu = async (req: Request, res: Response) => {
  try {
    const { name, description, price, imageUrl, category, isAvailable } = req.body;
    const numericPrice = typeof price === 'number' ? price : Number(String(price ?? '').trim());
    if (!Number.isFinite(numericPrice) || !Number.isInteger(numericPrice)) {
      return res.status(400).json({ message: 'Harga menu harus berupa bilangan bulat yang valid' });
    }

    // Validasi data menu menggunakan menu.service
    const validation = validateMenuData({
      name,
      price: numericPrice,
      category,
      description,
    });

    const parsedAvailable =
      isAvailable === undefined
        ? true
        : typeof isAvailable === 'string'
        ? isAvailable.toLowerCase() !== 'false'
        : Boolean(isAvailable);

    const menu = await prisma.menu.create({
      data: {
        name: name.trim(),
        description: description ? description.trim() : '',
        price: numericPrice,
        imageUrl: imageUrl ? imageUrl.trim() : '',
        category: validation.normalizedCategory,
        isAvailable: parsedAvailable,
      },
    });

    return res.status(201).json({ message: 'Menu berhasil ditambahkan', menu });
  } catch (error: any) {
    return res.status(400).json({ message: error.message || 'Gagal menambahkan menu baru' });
  }
};

export const updateMenu = async (req: Request, res: Response) => {
  try {
    const id = parseInt(String(req.params.id), 10);
    if (isNaN(id)) {
      return res.status(400).json({ message: 'ID menu tidak valid' });
    }

    const existing = await prisma.menu.findUnique({ where: { id } });
    if (!existing) {
      return res.status(404).json({ message: 'Menu tidak ditemukan' });
    }

    const { name, description, price, imageUrl, category, isAvailable } = req.body;

    const dataToUpdate: any = {};
    if (name !== undefined) {
      if (!name || name.trim().length === 0) {
        return res.status(400).json({ message: 'Nama menu tidak boleh kosong' });
      }
      dataToUpdate.name = name.trim();
    }
    if (description !== undefined) dataToUpdate.description = String(description).trim();
    if (price !== undefined) {
      const parsedPrice = typeof price === 'number' ? price : Number(String(price).trim());
      if (!Number.isFinite(parsedPrice) || !Number.isInteger(parsedPrice) || parsedPrice <= 0) {
        return res.status(400).json({ message: 'Harga menu harus berupa bilangan bulat lebih dari 0' });
      }
      dataToUpdate.price = parsedPrice;
    }
    if (imageUrl !== undefined) dataToUpdate.imageUrl = String(imageUrl).trim();
    if (category !== undefined) {
      const catCheck = validateMenuData({
        name: dataToUpdate.name || existing.name,
        price: dataToUpdate.price ?? existing.price,
        category: String(category),
      });
      dataToUpdate.category = catCheck.normalizedCategory;
    }
    if (isAvailable !== undefined) {
      dataToUpdate.isAvailable =
        typeof isAvailable === 'string' ? isAvailable.toLowerCase() !== 'false' : Boolean(isAvailable);
    }

    const updatedMenu = await prisma.menu.update({
      where: { id },
      data: dataToUpdate,
    });

    return res.json({ message: 'Menu berhasil diperbarui', menu: updatedMenu });
  } catch (error: any) {
    return res.status(400).json({ message: error.message || 'Gagal memperbarui menu' });
  }
};

export const deleteMenu = async (req: Request, res: Response) => {
  try {
    const id = parseInt(String(req.params.id), 10);
    if (isNaN(id)) {
      return res.status(400).json({ message: 'ID menu tidak valid' });
    }

    const orderItemCount = await prisma.orderItem.count({ where: { menuId: id } });
    const strategy = determineMenuDeletionStrategy(orderItemCount);

    if (strategy === 'DEACTIVATE') {
      const updated = await prisma.menu.update({
        where: { id },
        data: { isAvailable: false },
      });
      return res.json({
        message: 'Menu sudah pernah dipesan dalam riwayat transaksi; status diubah menjadi tidak tersedia (nonaktif)',
        menu: updated,
      });
    }

    await prisma.menu.delete({ where: { id } });
    return res.json({ message: 'Menu berhasil dihapus' });
  } catch (error: any) {
    return res.status(500).json({ message: 'Gagal menghapus menu', error: error.message });
  }
};

export const getCategories = async (req: Request, res: Response) => {
  try {
    const categories = getRegisteredCategories();
    return res.json({ categories });
  } catch (error: any) {
    return res.status(500).json({ message: 'Gagal mengambil kategori menu', error: error.message });
  }
};

export const addCategory = async (req: Request, res: Response) => {
  try {
    const { name } = req.body;
    const categories = registerCategory(name);
    return res.status(201).json({ message: 'Kategori berhasil ditambahkan', categories });
  } catch (error: any) {
    return res.status(400).json({ message: error.message || 'Gagal menambahkan kategori' });
  }
};

export const removeCategory = async (req: Request, res: Response) => {
  try {
    const name = String(req.params.name);
    const categories = unregisterCategory(name);
    return res.json({ message: 'Kategori berhasil dihapus', categories });
  } catch (error: any) {
    return res.status(400).json({ message: error.message || 'Gagal menghapus kategori' });
  }
};
