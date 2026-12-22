import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { note } = vi.hoisted(() => ({
  note: { findFirst: vi.fn(), update: vi.fn(), delete: vi.fn() },
}));

vi.mock('@lib/auth/getAuthorizedSessionUser', () => ({
  getAuthorizedSessionUser: async () => ({ id: 'user-1', email: 'me@example.com' }),
}));
vi.mock('@lib/prisma/prismaClient', () => ({ default: { note } }));

import { DELETE, PUT } from './route';

const ID = '3f0c2f9e-6f0b-4c43-9d35-0d6a2f1f7a10';
const context = { params: Promise.resolve({ id: ID }) };
const where = { id: ID, userId: 'user-1' };

describe('notes/[id] writes', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    note.findFirst.mockResolvedValue({ id: ID });
  });

  it('updates and deletes with the user id in the where clause', async () => {
    const body = JSON.stringify({ title: 'T', content: 'C' });
    note.update.mockResolvedValue({ id: ID });

    expect((await PUT(new NextRequest('http://localhost/', { method: 'PUT', body }), context)).status).toBe(200);
    expect(note.update).toHaveBeenCalledWith({ where, data: { title: 'T', content: 'C' } });

    expect((await DELETE(new NextRequest('http://localhost/', { method: 'DELETE' }), context)).status).toBe(200);
    expect(note.delete).toHaveBeenCalledWith({ where });
  });
});
