import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { CreateEventDto, TicketTypeInputDto } from './create-event.dto';
import { UpdateEventDto } from './update-event.dto';

const validEvent = {
  title: 'Robotics Bootcamp',
  description: 'A hands-on weekend bootcamp covering robotics fundamentals and sensors.',
  categoryName: 'Workshops',
  venue: 'Robotics Lab',
  startsAt: '2027-02-14T09:00:00.000Z',
  endsAt: '2027-02-14T17:00:00.000Z',
  maxCapacity: 40,
  ticketTypes: [
    { name: 'General Admission', price: 250, quantity: 30 },
    { name: 'Student Pass', price: 0, quantity: 10 },
  ],
};

async function validateEvent(overrides: Record<string, unknown> = {}) {
  const dto = plainToInstance(CreateEventDto, { ...validEvent, ...overrides });
  return validate(dto);
}

/** Flattens nested class-validator error trees into "path message" strings. */
function messagesOf(errors: Array<{ property: string; constraints?: Record<string, string>; children?: any[] }>, prefix = ''): string {
  return errors
    .flatMap((error) => {
      const path = prefix ? `${prefix}.${error.property}` : error.property;
      const own = Object.values(error.constraints ?? {}).map((message) => `${path} ${message}`);
      return [...own, ...messagesOf(error.children ?? [], path).split(' | ').filter(Boolean)];
    })
    .join(' | ');
}

describe('CreateEventDto validation', () => {
  it('accepts a fully valid event including free tickets', async () => {
    expect(await validateEvent()).toHaveLength(0);
  });

  it('accepts valid event access values', async () => {
    expect(await validateEvent({ access: 'INSTITUTION_ONLY' })).toHaveLength(0);
    expect(await validateEvent({ access: 'EXTERNAL_ALLOWED' })).toHaveLength(0);
    expect(await validateEvent({ access: 'OPEN_TO_ALL' })).toHaveLength(0);
  });

  it('rejects invalid event access values and organizerId spoofing', async () => {
    expect(await validateEvent({ access: 'PRIVATE' }).then((errors) => errors.length)).toBeGreaterThan(0);
    const dto = plainToInstance(CreateEventDto, {
      ...validEvent,
      organizerId: 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee',
    });
    const errors = await validate(dto, { whitelist: true, forbidNonWhitelisted: true });
    expect(errors.map((error) => error.property)).toContain('organizerId');
  });

  it('rejects a negative event capacity', async () => {
    const errors = await validateEvent({ maxCapacity: -5 });
    expect(errors.length).toBeGreaterThan(0);
    expect(messagesOf(errors)).toContain('maxCapacity');
  });

  it('rejects zero event capacity', async () => {
    const errors = await validateEvent({ maxCapacity: 0 });
    expect(messagesOf(errors)).toContain('maxCapacity');
  });

  it('rejects negative ticket prices', async () => {
    const errors = await validateEvent({
      ticketTypes: [{ name: 'General', price: -1, quantity: 10 }],
    });
    expect(messagesOf(errors)).toContain('ticketTypes.0.price');
  });

  it('rejects negative and zero ticket quantities', async () => {
    const negative = await validateEvent({
      ticketTypes: [{ name: 'General', price: 10, quantity: -3 }],
    });
    expect(messagesOf(negative)).toContain('ticketTypes.0.quantity');
    const zero = await validateEvent({ ticketTypes: [{ name: 'General', price: 10, quantity: 0 }] });
    expect(messagesOf(zero)).toContain('ticketTypes.0.quantity');
  });

  it('requires at least one ticket type', async () => {
    const errors = await validateEvent({ ticketTypes: [] });
    expect(messagesOf(errors)).toContain('ticketTypes');
  });

  it('rejects free-text price strings that are not numbers', async () => {
    const dto = plainToInstance(CreateEventDto, {
      ...validEvent,
      ticketTypes: [{ name: 'General', price: 'lots', quantity: 10 }],
    });
    const errors = await validate(dto);
    expect(messagesOf(errors)).toContain('ticketTypes.0.price');
  });

  it('rejects missing titles and short descriptions', async () => {
    const noTitle = await validateEvent({ title: '' });
    expect(messagesOf(noTitle)).toContain('title');
    const shortDescription = await validateEvent({ description: 'too short' });
    expect(messagesOf(shortDescription)).toContain('description');
  });

  it('rejects malformed date strings', async () => {
    const errors = await validateEvent({ startsAt: 'not-a-date' });
    expect(messagesOf(errors)).toContain('startsAt');
  });

  it('accepts optional sales windows on ticket types', async () => {
    const errors = await validateEvent({
      ticketTypes: [
        {
          name: 'Early Bird',
          price: 75,
          quantity: 50,
          salesStartsAt: '2027-01-01T00:00:00.000Z',
          salesEndsAt: '2027-02-01T00:00:00.000Z',
        },
      ],
    });
    expect(errors).toHaveLength(0);
  });

  it('rejects unknown fields (mass-assignment protection)', async () => {
    const dto = plainToInstance(CreateEventDto, { ...validEvent, status: 'PUBLISHED', id: 'x' });
    const errors = await validate(dto, { whitelist: true, forbidNonWhitelisted: true });
    expect(errors.length).toBeGreaterThan(0);
  });
});

describe('TicketTypeInputDto validation', () => {
  it('requires a name', async () => {
    const dto = plainToInstance(TicketTypeInputDto, { price: 10, quantity: 5 });
    const errors = await validate(dto);
    expect(messagesOf(errors)).toContain('name');
  });

  it('accepts a free ticket with price 0', async () => {
    const dto = plainToInstance(TicketTypeInputDto, { name: 'Student Pass', price: 0, quantity: 5 });
    expect(await validate(dto)).toHaveLength(0);
  });
});

describe('UpdateEventDto validation', () => {
  it('allows partial updates', async () => {
    const dto = plainToInstance(UpdateEventDto, { title: 'Renamed Event Title' });
    expect(await validate(dto)).toHaveLength(0);
  });

  it('still enforces constraints on provided fields', async () => {
    const dto = plainToInstance(UpdateEventDto, { maxCapacity: -100 });
    const errors = await validate(dto);
    expect(messagesOf(errors)).toContain('maxCapacity');
  });
});
