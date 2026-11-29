import { Role } from '@prisma/client';

declare global {
  namespace Express {
    interface Request {
      user?: {
        userId: string;
        organizationId: string;
        role: Role;
      };
      /** Raw request body buffer – captured by express.json({ verify }) for webhook signature verification. */
      rawBody?: Buffer;
    }
  }
}
