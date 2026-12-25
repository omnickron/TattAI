// Demo data for local testing of the rebuild: a second campaign, contacts with several
// inquiries, a returning customer, normal (walk-in) appointments with prices and deposits,
// past tattoos with revenue, Kundenkarte details, groups, an automation, chats and the
// order list. Runs after `prisma db seed` (needs its tattooers and templates).
//
//   npm run db:demo            create (skipped if already there)
//   npm run db:demo -- --reset remove the demo data again
//
// Only for a local database: refuses NODE_ENV=production and any database host other than
// localhost, so it can never fill the server.
import "dotenv/config";
import type { Prisma } from "../src/generated/prisma/client";
import { createPrismaClient } from "../src/lib/prisma-client";
import { addDays, localDateOf, startOfLocalDay, zonedTimeToUtc } from "../src/lib/time";

const TZ = "Europe/Berlin";
const CAMPAIGN_ID = "demo-fruehling";
/** All demo contacts use numbers from this (unassigned) range */
const PHONE_PREFIX = "+4915790";
const DEMO_TAG = "(Demo)";

function assertLocal() {
  const url = process.env.DATABASE_URL ?? "";
  let host = "";
  try {
    host = new URL(url).hostname;
  } catch {
    // ignore: handled below
  }
  if (process.env.NODE_ENV === "production" || !["localhost", "127.0.0.1", "::1"].includes(host)) {
    console.error(
      `Abgebrochen: Demo-Daten nur für eine lokale Datenbank (gefunden: "${host || "?"}").`,
    );
    process.exit(1);
  }
}

assertLocal();
const prisma = createPrismaClient();

const phone = (n: number) => `${PHONE_PREFIX}${String(n).padStart(5, "0")}`;
const today = localDateOf(new Date(), TZ);
/** Local date and time ("HH:MM") → UTC */
const at = (localDate: string, time: string) => {
  const [h, m] = time.split(":").map(Number);
  return zonedTimeToUtc(localDate, h * 60 + m, TZ);
};
const euro = (v: number) => v * 100;

async function reset() {
  const leads = await prisma.lead.findMany({
    where: { OR: [{ phoneE164: { startsWith: PHONE_PREFIX } }, { campaignId: CAMPAIGN_ID }] },
    select: { id: true },
  });
  await prisma.lead.deleteMany({ where: { id: { in: leads.map((l) => l.id) } } });
  await prisma.contact.deleteMany({ where: { phoneE164: { startsWith: PHONE_PREFIX } } });
  await prisma.automation.deleteMany({ where: { name: { endsWith: DEMO_TAG } } });
  await prisma.contactGroup.deleteMany({ where: { name: { endsWith: DEMO_TAG } } });
  await prisma.campaign.deleteMany({ where: { id: CAMPAIGN_ID } });
  await prisma.orderItem.deleteMany({ where: { name: { endsWith: DEMO_TAG } } });
  await prisma.whatsAppTemplate.deleteMany({
    where: { name: "demo_abgeheilt", automations: { none: {} }, broadcasts: { none: {} } },
  });
  console.log(`Demo-Daten entfernt (${leads.length} Anfragen).`);
}

type SessionSpec = {
  /** Days from today (negative = past) */
  in: number;
  time?: string;
  price?: number | null;
  deposit?: number;
  /** Past sessions: attended with this final price (default: planned price) */
  final?: number;
  noShow?: boolean;
};

async function main() {
  if (process.argv.includes("--reset")) return reset();
  if (await prisma.campaign.findUnique({ where: { id: CAMPAIGN_ID } })) {
    console.log("Demo-Daten sind schon da. Neu anlegen: npm run db:demo -- --reset, dann erneut.");
    return;
  }
  const tattooers = await prisma.tattooerProfile.findMany({
    where: { user: { role: "TATTOOER", active: true } },
    include: { user: { select: { id: true, name: true } } },
    orderBy: { createdAt: "asc" },
  });
  const admin = await prisma.user.findFirst({ where: { role: "ADMIN" } });
  const firstContact = await prisma.whatsAppTemplate.findFirst({
    where: { purpose: "FIRST_CONTACT" },
  });
  if (tattooers.length < 2 || !admin) {
    console.error("Bitte zuerst `npm run db:seed` ausführen (Admin und Tätowierer fehlen).");
    process.exit(1);
  }
  const [alex, kim, sam = tattooers[0]] = tattooers;

  // --- Second campaign -----------------------------------------------------------------
  await prisma.campaign.create({
    data: {
      id: CAMPAIGN_ID,
      name: "Frühlingsaktion",
      description: "Demo: zweite Kampagne parallel zum Gewinnspiel",
      firstContactTemplateId: firstContact?.id ?? null,
      botNotes: "Frühlingsaktion: 10 % auf das erste Tattoo bis Ende April (Demo).",
      forms: { create: { metaFormId: "demo-form-fruehling", label: "Frühling Formular" } },
      fairnessShares: {
        create: tattooers.map((t, i) => ({ tattooerId: t.id, weight: i === 0 ? 2 : 1 })),
      },
    },
  });

  let n = 0;
  let consultationHour = 0;
  /** A consultation slot that never overlaps another demo consultation */
  const slot = (dayOffset: number) => {
    const h = 9 + (consultationHour++ % 9);
    return at(addDays(today, dayOffset), `${String(h).padStart(2, "0")}:00`);
  };

  async function person(input: {
    name: string;
    campaignId: string;
    status?: Prisma.LeadCreateInput["status"];
    daysAgo?: number;
    contact?: Partial<Prisma.ContactUncheckedCreateInput>;
    summary?: Record<string, unknown>;
    contactId?: string;
    phoneNo?: number;
  }) {
    const no = input.phoneNo ?? ++n;
    const e164 = phone(no);
    const contactId =
      input.contactId ??
      (
        await prisma.contact.create({
          data: { name: input.name, phoneE164: e164, ...input.contact },
        })
      ).id;
    const createdAt = new Date(Date.now() - (input.daysAgo ?? 3) * 86_400_000);
    const meta = input.campaignId !== "direct";
    return prisma.lead.create({
      data: {
        source: meta ? "META_LEAD_AD" : "MANUAL",
        campaignId: input.campaignId,
        contactId,
        name: input.name,
        phoneRaw: e164,
        phoneE164: e164,
        phoneValid: true,
        metaLeadId: meta ? `demo-${no}-${input.campaignId}` : null,
        metaFormId: meta ? (input.campaignId === CAMPAIGN_ID ? "demo-form-fruehling" : null) : null,
        whatsappConsent: meta,
        whatsappConsentAt: meta ? createdAt : null,
        whatsappConsentText: meta ? "[Demo] Einwilligung WhatsApp-Kontakt" : null,
        status: input.status ?? "NEW",
        statusChangedAt: createdAt,
        createdAt,
        tattooSummary: (input.summary ?? undefined) as Prisma.InputJsonValue | undefined,
        // Without a campaign the bot never answers
        ...(meta ? {} : { botEnabled: false, botDisabledReason: "NO_CAMPAIGN" }),
      },
    });
  }

  /** A won tattoo for the lead: consultation (or walk-in) plus sessions */
  async function tattoo(
    leadId: string,
    tattooerId: string,
    sessions: SessionSpec[],
    opts: { walkIn?: boolean; consultationIn?: number } = {},
  ) {
    const startsAt = slot(opts.consultationIn ?? -30);
    await prisma.consultation.create({
      data: {
        leadId,
        tattooerId,
        walkIn: opts.walkIn ?? false,
        startsAt,
        endsAt: opts.walkIn ? startsAt : new Date(startsAt.getTime() + 30 * 60_000),
        status: "HELD",
        tattooBooked: true,
        sessionPlan: sessions.length > 1 ? "MULTIPLE" : "SINGLE",
        outcomeRecordedAt: startsAt,
        tattooBookings: {
          create: sessions.map((s, i) => {
            const day = addDays(today, s.in);
            const start = at(day, s.time ?? "12:00");
            const past = s.in < 0;
            const price = s.price === undefined ? 300 : s.price;
            return {
              sessionNumber: i + 1,
              date: startOfLocalDay(day, TZ),
              startsAt: start,
              endsAt: new Date(start.getTime() + 3 * 3600_000),
              amountCents: price == null ? null : euro(price),
              depositCents: s.deposit ? euro(s.deposit) : null,
              attendance: past ? (s.noShow ? "NO_SHOW" : "ATTENDED") : null,
              attendanceRecordedAt: past ? start : null,
              finalAmountCents: past && !s.noShow ? euro(s.final ?? price ?? 0) : null,
            };
          }),
        },
      },
    });
  }

  // --- Frühlingsaktion: new inquiries in different stages ------------------------------
  await person({ name: "Lea Winter", campaignId: CAMPAIGN_ID, daysAgo: 0 });
  await person({ name: "Jonas Pohl", campaignId: CAMPAIGN_ID, status: "CONTACTED", daysAgo: 1 });
  const mia = await person({
    name: "Mia Sommer",
    campaignId: CAMPAIGN_ID,
    status: "IN_CHAT",
    daysAgo: 1,
    summary: { motif: "Kleiner Mond mit Sternen", placement: "Handgelenk", style: "Fineline" },
  });
  await prisma.message.createMany({
    data: [
      {
        leadId: mia.id,
        direction: "OUTBOUND",
        templateName: firstContact?.name ?? "erstkontakt",
        body: "Hallo Mia, danke für deine Tattoo-Anfrage! Erzähl uns gern, was du dir vorstellst.",
        status: "read",
        sentAt: new Date(Date.now() - 26 * 3600_000),
      },
      {
        leadId: mia.id,
        direction: "INBOUND",
        body: "Hi! Ich hätte gern einen kleinen Mond mit Sternen am Handgelenk, eher fein.",
        status: "received",
        sentAt: new Date(Date.now() - 3 * 3600_000),
      },
      {
        leadId: mia.id,
        direction: "OUTBOUND",
        body: "Wie schön! Magst du zur Beratung vorbeikommen? Ich hätte Donnerstag 15 Uhr oder Freitag 11 Uhr.",
        status: "delivered",
        sentByBot: true,
        sentAt: new Date(Date.now() - 2.9 * 3600_000),
      },
    ],
  });
  await prisma.lead.update({
    where: { id: mia.id },
    data: { lastInboundAt: new Date(Date.now() - 3 * 3600_000) },
  });
  for (const [i, name] of ["Finn Keller", "Emma Brandt", "Noah Seidel"].entries()) {
    const l = await person({
      name,
      campaignId: CAMPAIGN_ID,
      status: "CONSULTATION_BOOKED",
      daysAgo: 4 + i,
      summary: { motif: ["Blumenranke", "Kompass", "Schriftzug"][i], placement: "Unterarm" },
    });
    const startsAt = slot(2 + i);
    await prisma.consultation.create({
      data: {
        leadId: l.id,
        tattooerId: tattooers[i % tattooers.length].id,
        startsAt,
        endsAt: new Date(startsAt.getTime() + 30 * 60_000),
      },
    });
    await prisma.lead.update({
      where: { id: l.id },
      data: { botEnabled: false, botDisabledReason: "BOOKED", botDisabledAt: new Date() },
    });
  }
  const lina = await person({
    name: "Lina Roth",
    campaignId: CAMPAIGN_ID,
    status: "TATTOO_BOOKED",
    daysAgo: 20,
    summary: { motif: "Schmetterling", placement: "Schulter", color: "color" },
  });
  await tattoo(lina.id, alex.id, [{ in: 9, price: 450, deposit: 100 }], { consultationIn: -14 });
  const ben = await person({
    name: "Ben Hoffmann",
    campaignId: CAMPAIGN_ID,
    status: "TATTOO_BOOKED",
    daysAgo: 25,
  });
  await tattoo(
    ben.id,
    kim.id,
    [
      { in: 16, price: 600, deposit: 150 },
      { in: 44, price: 600 },
      { in: 72, price: null },
    ],
    { consultationIn: -18 },
  );

  // --- Returning customer: had a tattoo (Gewinnspiel), now fills the Frühling form -----
  const sarahFirst = await person({
    name: "Sarah Lange",
    campaignId: "gewinnspiel",
    status: "TATTOO_BOOKED",
    daysAgo: 120,
    contact: { moreTattoos: "YES", style: "Blackwork", instagram: "sarah.lange.ink" },
    summary: { motif: "Mandala", placement: "Oberschenkel", style: "Blackwork" },
  });
  await tattoo(sarahFirst.id, kim.id, [{ in: -60, price: 500, final: 550 }], {
    consultationIn: -100,
  });
  await prisma.contact.update({
    where: { id: sarahFirst.contactId! },
    data: { favoriteTattooerId: kim.id },
  });
  const sarahAgain = await person({
    name: "Sarah Lange",
    campaignId: CAMPAIGN_ID,
    daysAgo: 0,
    contactId: sarahFirst.contactId!,
    phoneNo: n,
  });
  await prisma.lead.update({
    where: { id: sarahAgain.id },
    data: {
      knownCustomerAt: new Date(),
      assignedTattooerId: kim.id,
      botEnabled: false,
      botDisabledAt: new Date(),
      botDisabledReason: "KNOWN_CUSTOMER",
      botHandoverAt: new Date(),
      botHandoverNote:
        "Bestandskunde hat erneut angefragt (Kampagne „Frühlingsaktion“) – keine automatischen Nachrichten, bitte selbst melden.",
    },
  });

  // --- Gewinnspiel: past tattoos (customers for groups, broadcasts, automations) --------
  const past = [
    { name: "Tim Krüger", t: alex, days: -40, price: 350, more: "MAYBE", style: "Old School" },
    { name: "Julia Wolf", t: kim, days: -32, price: 800, more: "YES", style: "Realistik" },
    { name: "Paul Neumann", t: sam, days: -9, price: 250, more: "NO", style: "Fineline" },
    { name: "Hanna Schulz", t: alex, days: -95, price: 1200, more: "YES", style: "Japanisch" },
  ] as const;
  const customers: string[] = [];
  for (const p of past) {
    const l = await person({
      name: p.name,
      campaignId: "gewinnspiel",
      status: "TATTOO_BOOKED",
      daysAgo: -p.days + 30,
      contact: { moreTattoos: p.more, style: p.style },
    });
    await tattoo(l.id, p.t.id, [{ in: p.days, price: p.price, deposit: 100 }], {
      consultationIn: p.days - 20,
    });
    customers.push(l.contactId!);
  }
  const noShow = await person({ name: "Max Vogel", campaignId: "gewinnspiel", daysAgo: 50 });
  await tattoo(noShow.id, sam.id, [{ in: -12, price: 400, deposit: 100, noShow: true }], {
    consultationIn: -40,
  });

  // --- Normal appointments (without campaign, entered in the calendar) -----------------
  const normal = [
    { name: "Stammkunde Erik", t: alex, sessions: [{ in: 5, price: 700, deposit: 200 }] },
    { name: "Laura Becker", t: kim, sessions: [{ in: 12, price: 350 }] },
    {
      name: "David Fischer",
      t: sam,
      sessions: [
        { in: 23, price: 900, deposit: 250 },
        { in: 51, price: 900 },
      ],
    },
    { name: "Nina Hartmann", t: alex, sessions: [{ in: 38, price: null }] },
    { name: "Ole Jansen", t: kim, sessions: [{ in: 66, price: 1500, deposit: 300 }] },
    { name: "Clara Busch", t: sam, sessions: [{ in: 130, price: 500 }] },
    { name: "Felix Braun", t: alex, sessions: [{ in: -20, price: 450 }] },
  ];
  for (const x of normal) {
    const l = await person({ name: x.name, campaignId: "direct", status: "TATTOO_BOOKED" });
    await tattoo(l.id, x.t.id, x.sessions, { walkIn: true, consultationIn: -5 });
    if (x.sessions.some((s) => s.in < 0)) customers.push(l.contactId!);
  }

  // --- Groups and an automation --------------------------------------------------------
  await prisma.contactGroup.create({
    data: {
      name: `VIP-Kunden ${DEMO_TAG}`,
      members: { create: customers.slice(0, 3).map((contactId) => ({ contactId })) },
    },
  });
  const wantMore = await prisma.contactGroup.create({
    data: {
      name: `Wollen weitere Tattoos ${DEMO_TAG}`,
      filter: { customersOnly: true, moreTattoos: ["YES", "MAYBE"] },
    },
  });
  const healed = await prisma.whatsAppTemplate.upsert({
    where: { name_language: { name: "demo_abgeheilt", language: "de" } },
    update: {},
    create: {
      purpose: "BROADCAST",
      name: "demo_abgeheilt",
      category: "MARKETING",
      bodyText: "Hallo {{Vorname}}, wie ist dein Tattoo bei {{Tätowierer}} abgeheilt? [Demo]",
      status: "APPROVED",
      approvedName: "demo_abgeheilt",
      approvedText: "Hallo {{Vorname}}, wie ist dein Tattoo bei {{Tätowierer}} abgeheilt? [Demo]",
      approvedAt: new Date(),
    },
  });
  // Switched off: switch it on in "Nachrichten" to try it out
  await prisma.automation.create({
    data: {
      name: `Wie ist es abgeheilt? ${DEMO_TAG}`,
      trigger: "AFTER_SESSION",
      daysAfter: 30,
      templateId: healed.id,
      active: false,
    },
  });
  await prisma.automation.create({
    data: {
      name: `Lust auf ein neues Tattoo? ${DEMO_TAG}`,
      trigger: "SINCE_LAST_SESSION",
      daysAfter: 180,
      groupId: wantMore.id,
      templateId: healed.id,
      active: false,
    },
  });

  // --- Order list ----------------------------------------------------------------------
  const users = [admin.id, alex.user.id, kim.user.id];
  await prisma.orderItem.createMany({
    data: [
      { name: `Grüne Seife ${DEMO_TAG}`, quantity: "2 Kanister", createdById: users[1] },
      { name: `Nadeln 5RL ${DEMO_TAG}`, quantity: "1 Box", createdById: users[2] },
      { name: `Stencil-Papier ${DEMO_TAG}`, createdById: users[0] },
      {
        name: `Handschuhe M ${DEMO_TAG}`,
        quantity: "3 Packungen",
        createdById: users[2],
        doneAt: new Date(Date.now() - 2 * 86_400_000),
        doneById: admin.id,
      },
    ],
  });

  console.log(
    "Demo-Daten angelegt: Kampagne „Frühlingsaktion“, Bestandskundin Sarah Lange, " +
      `${normal.length} normale Termine, Gruppen, 2 Automationen (aus), Bestellliste.`,
  );
}

main()
  .catch((err) => {
    console.error(err);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
