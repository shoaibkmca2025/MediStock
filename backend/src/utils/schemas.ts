import { z } from 'zod';

// Shared field validators (docs/VALIDATION.md).
export const zEmail = z.string().trim().toLowerCase().max(254).pipe(z.email('Invalid email address'));
export const zText = (max = 200) => z.string().trim().min(1, 'Required').max(max);
export const zOptText = (max = 500) => z.string().trim().max(max).optional();
export const zId = z.string().trim().min(1).max(64);
export const zQty = z.number().int().positive();
export const zMoney = z.number().finite().nonnegative();
export const zPct = (max = 100) => z.number().finite().min(0).max(max);
export const zPassword = z.string().min(8, 'Password must be at least 8 characters').max(128);
export const zActionKey = z.string().trim().min(8).max(100);
export const zStoreRole = z.enum(['OWNER', 'COUNTER', 'INVENTORY']);

export const zPage = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(200).default(50),
});
