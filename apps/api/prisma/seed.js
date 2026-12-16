/* eslint-disable no-console */
/**
 * Development seed for CampusPass.
 *
 * Creates the standard event taxonomy, a dev ADMIN/STUDENT account and a set
 * of demo events (published, draft and cancelled) so the student homepage and
 * admin dashboard can be explored locally. Idempotent: re-running updates
 * nothing that already exists.
 *
 * Usage:  npm run seed -w @campuspass/api
 * Admin:  admin@campuspass.edu / AdminPass123!   (change via env ADMIN_EMAIL / ADMIN_PASSWORD)
 * Student: student@campuspass.edu / StudentPass123!
 */
const { config } = require('dotenv');
const { resolve } = require('path');
const fs = require('fs');
config({
  path: [
    resolve(process.cwd(), '.env'),
    resolve(process.cwd(), '..', '.env'),
    resolve(process.cwd(), '..', '..', '.env'),
  ],
});

const { PrismaClient } = require('@prisma/client');
const { PrismaPg } = require('@prisma/adapter-pg');
const bcrypt = require('bcryptjs');

const CATEGORIES = [
  'Cultural Festivals',
  'Technical Festivals',
  'Hackathons',
  'Workshops',
  'Seminars',
  'Sports',
  'Guest Lectures',
  'College Celebrations',
];

const daysFromNow = (days, hour = 18, minute = 0) => {
  const date = new Date();
  date.setUTCDate(date.getUTCDate() + days);
  date.setUTCHours(hour, minute, 0, 0);
  return date;
};

const slugify = (input) =>
  input
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);

async function ensureUser(prisma, email, name, password, role) {
  const existing = await prisma.user.findUnique({ where: { email } });
  if (existing) return existing;
  const passwordHash = await bcrypt.hash(password, 12);
  return prisma.user.create({
    data: {
      email,
      passwordHash,
      roles: { create: { role } },
      profile: { create: { name } },
    },
  });
}

async function ensureVenue(prisma, name, address) {
  const existing = await prisma.venue.findFirst({ where: { name: { equals: name, mode: 'insensitive' } } });
  if (existing) return existing;
  return prisma.venue.create({ data: { name, address } });
}

/** Uses a bundled demo poster when the file is present (posters are not committed). */
function resolvePoster(spec) {
  if (spec.posterUrl) return spec.posterUrl;
  if (!spec.posterFile) return null;
  const file = resolve(process.cwd(), 'uploads', spec.posterFile);
  return fs.existsSync(file) ? `/uploads/${spec.posterFile}` : null;
}

async function ensureEvent(prisma, spec) {
  const slug = slugify(spec.title);
  const existing = await prisma.event.findUnique({ where: { slug } });
  if (existing) return { event: existing, created: false };

  const category = await prisma.eventCategory.upsert({
    where: { name: spec.category },
    update: {},
    create: { name: spec.category },
  });
  const venue = await ensureVenue(prisma, spec.venue, spec.venueAddress);

  const event = await prisma.event.create({
    data: {
      slug,
      title: spec.title,
      description: spec.description,
      status: spec.status,
      featured: Boolean(spec.featured),
      maxCapacity: spec.maxCapacity,
      categoryId: category.id,
      venueId: venue.id,
      registrationOpensAt: spec.registrationOpensAt ?? null,
      registrationDeadline: spec.registrationDeadline ?? null,
      posterUrl: resolvePoster(spec),
    },
  });
  await prisma.eventSchedule.create({
    data: { eventId: event.id, startsAt: spec.startsAt, endsAt: spec.endsAt },
  });
  await prisma.ticketType.createMany({
    data: spec.ticketTypes.map((ticket) => ({
      eventId: event.id,
      name: ticket.name,
      description: ticket.description ?? null,
      price: ticket.price,
      capacity: ticket.quantity,
      salesStartsAt: ticket.salesStartsAt ?? null,
      salesEndsAt: ticket.salesEndsAt ?? null,
    })),
  });
  return { event, created: true };
}

async function main() {
  const prisma = new PrismaClient({
    adapter: process.env.DATABASE_URL
      ? new PrismaPg({ connectionString: process.env.DATABASE_URL })
      : undefined,
  });

  for (const name of CATEGORIES) {
    await prisma.eventCategory.upsert({ where: { name }, update: {}, create: { name } });
  }

  const adminEmail = (process.env.ADMIN_EMAIL || 'admin@campuspass.edu').toLowerCase();
  const adminPassword = process.env.ADMIN_PASSWORD || 'AdminPass123!';
  const studentEmail = (process.env.STUDENT_EMAIL || 'student@campuspass.edu').toLowerCase();
  const studentPassword = process.env.STUDENT_PASSWORD || 'StudentPass123!';

  await ensureUser(prisma, adminEmail, 'Campus Administrator', adminPassword, 'ADMIN');
  await ensureUser(prisma, studentEmail, 'Demo Student', studentPassword, 'STUDENT');

  const events = [
    {
      title: 'Riviera 2026 — Cultural Night',
      posterFile: 'dcf95193-db08-4083-afcb-8e1bfe7eaaea.png',
      category: 'Cultural Festivals',
      description:
        'The flagship cultural extravaganza of the year: classical dance, live band performances, fashion walk and a headline concert under the open sky. Expect performances from twelve college troupes and a celebrity guest jury.',
      venue: 'Main Auditorium',
      venueAddress: 'Administration Block, North Campus',
      status: 'PUBLISHED',
      featured: true,
      maxCapacity: 800,
      startsAt: daysFromNow(12, 17, 30),
      endsAt: daysFromNow(12, 22, 30),
      registrationOpensAt: daysFromNow(-10),
      registrationDeadline: daysFromNow(11),
      ticketTypes: [
        { name: 'General Admission', description: 'Standard seating', price: 200, quantity: 600 },
        { name: 'VIP', description: 'Front rows + backstage pass', price: 500, quantity: 120 },
        { name: 'Early Bird', description: 'Discounted first release', price: 150, quantity: 80, salesEndsAt: daysFromNow(3) },
      ],
    },
    {
      title: 'Neon Code Hackathon 2026',
      posterFile: '425285d0-a520-4c95-aa17-e761b1f4553a.png',
      category: 'Hackathons',
      description:
        'A 24-hour overnight hackathon on campus. Build products around AI for social good, get mentorship from industry engineers and compete for prizes worth ₹2,00,000. Food, swag and cloud credits included.',
      venue: 'Innovation Lab',
      venueAddress: 'Engineering Block, Room 101',
      status: 'PUBLISHED',
      featured: true,
      maxCapacity: 300,
      startsAt: daysFromNow(20, 9, 0),
      endsAt: daysFromNow(21, 9, 0),
      registrationOpensAt: daysFromNow(-7),
      registrationDeadline: daysFromNow(18),
      ticketTypes: [
        { name: 'Student Pass', description: 'Free entry with valid college ID', price: 0, quantity: 240 },
        { name: 'General Admission', description: 'Includes meals and swag kit', price: 150, quantity: 60 },
      ],
    },
    {
      title: 'Hands-on AI & Machine Learning Workshop',
      posterFile: '0f5f8f65-3e6e-4faa-a3de-ec138a44950f.png',
      category: 'Workshops',
      description:
        'A full-day practical workshop covering Python for data science, model training and deployment. Beginners welcome — bring a laptop; datasets and notebooks are provided. Certificate of completion for all attendees.',
      venue: 'CSE Seminar Hall',
      venueAddress: 'Computer Science Block, Level 2',
      status: 'PUBLISHED',
      featured: false,
      maxCapacity: 120,
      startsAt: daysFromNow(6, 9, 30),
      endsAt: daysFromNow(6, 17, 0),
      registrationOpensAt: daysFromNow(-5),
      registrationDeadline: daysFromNow(5),
      ticketTypes: [
        { name: 'General Admission', description: 'Includes lunch and kit', price: 100, quantity: 90 },
        { name: 'Early Bird', description: 'Discounted first release', price: 75, quantity: 30, salesEndsAt: daysFromNow(2) },
      ],
    },
    {
      title: 'TechX Conference 2026',
      posterFile: '5905ef00-2692-4f08-8ce2-531e7a74ab6d.png',
      category: 'Technical Festivals',
      description:
        'Two days of keynotes, paper presentations and product demos from alumni founders and visiting engineers. Tracks on cloud native, robotics, cybersecurity and applied AI. Industry expo on the festival lawn.',
      venue: 'Main Auditorium',
      venueAddress: 'Administration Block, North Campus',
      status: 'PUBLISHED',
      featured: true,
      maxCapacity: 700,
      startsAt: daysFromNow(28, 9, 0),
      endsAt: daysFromNow(29, 18, 0),
      registrationOpensAt: daysFromNow(-3),
      registrationDeadline: daysFromNow(26),
      ticketTypes: [
        { name: 'General Admission', description: 'Day pass, all tracks', price: 300, quantity: 500 },
        { name: 'VIP', description: 'Two-day pass + lunch + front seating', price: 750, quantity: 100 },
        { name: 'Student Pass', description: 'Day pass with college ID', price: 150, quantity: 100 },
      ],
    },
    {
      title: 'Guest Lecture: Building a Career in Space Technology',
      posterFile: 'e8622ae8-cecd-49ca-be2a-8072cb653187.png',
      category: 'Guest Lectures',
      description:
        'Alumni from ISRO and private space startups share how they got in, what interviews really test and where the industry is heading. Open Q&A and CV clinic after the talk.',
      venue: 'CSE Seminar Hall',
      venueAddress: 'Computer Science Block, Level 2',
      status: 'PUBLISHED',
      featured: false,
      maxCapacity: 150,
      startsAt: daysFromNow(9, 15, 0),
      endsAt: daysFromNow(9, 17, 0),
      registrationOpensAt: daysFromNow(-4),
      registrationDeadline: daysFromNow(9),
      ticketTypes: [{ name: 'General Admission', description: 'Free entry', price: 0, quantity: 150 }],
    },
    {
      title: 'Inter-College Cricket Finals',
      posterFile: '8f805699-7bc0-4f18-b8d4-636db2317967.png',
      category: 'Sports',
      description:
        'The concluding match of the inter-college cricket championship. Cheer for the home team from the stands, with food stalls, live commentary and player awards after the final ball.',
      venue: 'Sports Ground',
      venueAddress: 'South Campus Athletics Field',
      status: 'PUBLISHED',
      featured: false,
      maxCapacity: 1000,
      startsAt: daysFromNow(15, 14, 0),
      endsAt: daysFromNow(15, 19, 0),
      registrationOpensAt: daysFromNow(-6),
      registrationDeadline: daysFromNow(14),
      ticketTypes: [
        { name: 'General Admission', description: 'Standing + stands access', price: 50, quantity: 900 },
        { name: 'VIP', description: 'Covered stand, refreshments', price: 150, quantity: 100 },
      ],
    },
    {
      title: 'Founder Fireside: From Campus Idea to Startup',
      posterFile: '353b5492-b641-4673-b793-aa7d5fae6428.png',
      category: 'Seminars',
      description:
        'An off-the-record fireside chat with two serial founders about validation, first hires, fundraising and surviving the first year. Bring your pitch questions.',
      venue: 'Open Air Theatre',
      venueAddress: 'Central Plaza',
      status: 'DRAFT',
      featured: false,
      maxCapacity: 250,
      startsAt: daysFromNow(40, 16, 0),
      endsAt: daysFromNow(40, 18, 0),
      registrationOpensAt: daysFromNow(10),
      registrationDeadline: daysFromNow(39),
      ticketTypes: [{ name: 'General Admission', description: 'Open seating', price: 0, quantity: 250 }],
    },
    {
      title: 'Annual College Day Celebration',
      posterFile: '6688976f-dc2b-4675-94ab-a93d15cf0db6.png',
      category: 'College Celebrations',
      description:
        'The annual day honours ceremony and cultural finale. This edition has been cancelled by the organisers; registered attendees will be notified when a new date is announced.',
      venue: 'Main Auditorium',
      venueAddress: 'Administration Block, North Campus',
      status: 'CANCELLED',
      featured: false,
      maxCapacity: 600,
      startsAt: daysFromNow(25, 17, 0),
      endsAt: daysFromNow(25, 21, 0),
      registrationDeadline: daysFromNow(24),
      ticketTypes: [{ name: 'General Admission', description: 'Standard seating', price: 100, quantity: 600 }],
    },
  ];

  let created = 0;
  for (const spec of events) {
    const result = await ensureEvent(prisma, spec);
    if (result.created) created += 1;
  }

  const counts = {
    categories: await prisma.eventCategory.count(),
    events: await prisma.event.count(),
    published: await prisma.event.count({ where: { status: 'PUBLISHED' } }),
    draft: await prisma.event.count({ where: { status: 'DRAFT' } }),
    cancelled: await prisma.event.count({ where: { status: 'CANCELLED' } }),
    users: await prisma.user.count(),
  };
  console.log('Seed complete:', counts, `(new events this run: ${created})`);
  console.log(`Admin login:   ${adminEmail} / ${adminPassword}`);
  console.log(`Student login: ${studentEmail} / ${studentPassword}`);
  await prisma.$disconnect();
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
