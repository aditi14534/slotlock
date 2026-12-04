import 'dotenv/config';
import { PrismaClient, Role } from '@prisma/client';
import { hashPassword } from '../src/utils/password';

const prisma = new PrismaClient();

const WORKING_DAYS = [1, 2, 3, 4, 5, 6] as const; // Monday (1) through Saturday (6)

const DEFAULT_SERVICES = [
  {
    name: 'Dental Consultation & Checkup',
    description: 'Comprehensive oral examination, digital assessment, and treatment plan.',
    durationMinutes: 30,
    bufferMinutes: 0,
    priceInPaise: 50000,
  },
  {
    name: 'Scaling & Polishing',
    description: 'Ultrasonic plaque removal and enamel polishing for healthy gums.',
    durationMinutes: 45,
    bufferMinutes: 0,
    priceInPaise: 150000,
  },
  {
    name: 'Root Canal Therapy',
    description: 'Single-sitting painless endodontic treatment with rotary instruments.',
    durationMinutes: 60,
    bufferMinutes: 0,
    priceInPaise: 350000,
  },
] as const;

async function upsertStaffAvailability(organizationId: string, staffId: string) {
  for (const dayOfWeek of WORKING_DAYS) {
    await prisma.availability.upsert({
      where: {
        staffId_dayOfWeek: {
          staffId,
          dayOfWeek,
        },
      },
      update: {
        startTime: '09:00',
        endTime: '17:00',
        isAvailable: true,
      },
      create: {
        organizationId,
        staffId,
        dayOfWeek,
        startTime: '09:00',
        endTime: '17:00',
        isAvailable: true,
      },
    });
  }
}

async function main() {
  const organization = await prisma.organization.upsert({
    where: { slug: 'apollo-dental' },
    update: {
      name: 'Apollo Dental Clinic',
      timezone: 'Asia/Kolkata',
    },
    create: {
      name: 'Apollo Dental Clinic',
      slug: 'apollo-dental',
      timezone: 'Asia/Kolkata',
    },
  });

  const passwordHash = await hashPassword('Password@123');

  const drAditi = await prisma.user.upsert({
    where: {
      organizationId_email: {
        organizationId: organization.id,
        email: 'aditi@apollo.com',
      },
    },
    update: {
      name: 'Dr. Aditi',
      role: Role.OWNER,
      passwordHash,
    },
    create: {
      organizationId: organization.id,
      email: 'aditi@apollo.com',
      name: 'Dr. Aditi',
      role: Role.OWNER,
      passwordHash,
    },
  });

  const drRohan = await prisma.user.upsert({
    where: {
      organizationId_email: {
        organizationId: organization.id,
        email: 'rohan@apollo.com',
      },
    },
    update: {
      name: 'Dr. Rohan Sharma',
      role: Role.STAFF,
      passwordHash,
    },
    create: {
      organizationId: organization.id,
      email: 'rohan@apollo.com',
      name: 'Dr. Rohan Sharma',
      role: Role.STAFF,
      passwordHash,
    },
  });

  for (const svc of DEFAULT_SERVICES) {
    const existing = await prisma.service.findFirst({
      where: {
        organizationId: organization.id,
        name: svc.name,
      },
    });

    if (!existing) {
      await prisma.service.create({
        data: {
          organizationId: organization.id,
          name: svc.name,
          description: svc.description,
          durationMinutes: svc.durationMinutes,
          bufferMinutes: svc.bufferMinutes,
          priceInPaise: svc.priceInPaise,
          isActive: true,
        },
      });
    }
  }

  await upsertStaffAvailability(organization.id, drAditi.id);
  await upsertStaffAvailability(organization.id, drRohan.id);

  console.log(
    `Seeded ${organization.slug}: Dr. Aditi & Dr. Rohan Sharma available Mon–Sat (09:00–17:00).`,
  );
}

main()
  .catch((err) => {
    console.error('Seed failed:', err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
