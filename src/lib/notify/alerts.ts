/**
 * Turns business events into outbox messages. Every function here is called after the main change has been saved,
 * and never throws: a problem writing a message is logged, and the enquiry, viewing or submission stays saved.
 */
import { eq } from "drizzle-orm";
import type { Db } from "@/db/client";
import { appointments, employees, enquiries, properties, users } from "@/db/schema";
import { formatDate } from "@/lib/locale";
import { siteSettings } from "@/lib/site";
import type { NotificationChannel } from "./constants";
import { enqueue } from "./outbox";
import * as t from "./templates";

async function safely(what: string, fn: () => Promise<unknown>) {
  try {
    await fn();
  } catch (e) {
    console.error(`[notify] could not queue ${what}`, e);
  }
}

async function staffContact(db: Db, userId: string) {
  const [s] = await db
    .select({ email: users.email, status: users.status, name: employees.fullName })
    .from(users)
    .innerJoin(employees, eq(employees.userId, users.id))
    .where(eq(users.id, userId));
  return s && s.status === "active" ? s : null;
}

/** The channel and address to reach a customer by, from how they asked to be contacted. */
export function customerRoute(e: { preferredContact: string; phone: string; email: string | null }): { channel: NotificationChannel; to: string } {
  if (e.preferredContact === "email" && e.email) return { channel: "email", to: e.email };
  if (e.preferredContact === "whatsapp") return { channel: "whatsapp", to: e.phone };
  return { channel: "sms", to: e.phone };
}

/** A new website enquiry: tell the assigned agent, and send the customer a receipt if they gave an email. */
export async function onEnquiryReceived(db: Db, enquiryId: string) {
  await safely("enquiry alerts", async () => {
    const [e] = await db
      .select({ id: enquiries.id, reference: enquiries.reference, name: enquiries.name, email: enquiries.email, assignedTo: enquiries.assignedTo, propertyReference: properties.reference })
      .from(enquiries)
      .leftJoin(properties, eq(properties.id, enquiries.propertyId))
      .where(eq(enquiries.id, enquiryId));
    if (!e) return;
    if (e.assignedTo) {
      const agent = await staffContact(db, e.assignedTo);
      if (agent) {
        await enqueue(db, {
          channel: "email",
          to: agent.email,
          message: t.enquiryForAgent({ agentName: agent.name, reference: e.reference, propertyReference: e.propertyReference, customerName: e.name, link: `${siteSettings().url}/staff/enquiries/${e.id}` }),
          entityType: "enquiry",
          entityId: e.id,
          userId: e.assignedTo,
        });
      }
    }
    if (e.email) {
      await enqueue(db, { channel: "email", to: e.email, message: t.enquiryReceipt({ customerName: e.name, reference: e.reference, propertyReference: e.propertyReference }), entityType: "enquiry", entityId: e.id });
    }
  });
}

/** An enquiry handed to a colleague: tell that colleague. */
export async function onEnquiryAssigned(db: Db, enquiryId: string, userId: string) {
  await safely("assignment alert", async () => {
    const [e] = await db
      .select({ id: enquiries.id, reference: enquiries.reference, name: enquiries.name, propertyReference: properties.reference })
      .from(enquiries)
      .leftJoin(properties, eq(properties.id, enquiries.propertyId))
      .where(eq(enquiries.id, enquiryId));
    const agent = await staffContact(db, userId);
    if (!e || !agent) return;
    await enqueue(db, {
      channel: "email",
      to: agent.email,
      message: t.enquiryForAgent({ agentName: agent.name, reference: e.reference, propertyReference: e.propertyReference, customerName: e.name, link: `${siteSettings().url}/staff/enquiries/${e.id}` }),
      entityType: "enquiry",
      entityId: e.id,
      userId,
    });
  });
}

async function appointmentContext(db: Db, appointmentId: string) {
  const [a] = await db
    .select({
      id: appointments.id,
      scheduledAt: appointments.scheduledAt,
      enquiryId: enquiries.id,
      name: enquiries.name,
      phone: enquiries.phone,
      email: enquiries.email,
      preferredContact: enquiries.preferredContact,
      propertyReference: properties.reference,
    })
    .from(appointments)
    .innerJoin(enquiries, eq(enquiries.id, appointments.enquiryId))
    .innerJoin(properties, eq(properties.id, appointments.propertyId))
    .where(eq(appointments.id, appointmentId));
  return a ?? null;
}

/** A viewing booked or cancelled: tell the customer the way they asked to be contacted. */
export async function onViewingChanged(db: Db, appointmentId: string, change: "booked" | "cancelled") {
  await safely(`viewing ${change} message`, async () => {
    const a = await appointmentContext(db, appointmentId);
    if (!a) return;
    const when = formatDate(a.scheduledAt, "weekdayYearTime");
    const message = change === "booked" ? t.viewingBooked({ customerName: a.name, propertyReference: a.propertyReference, when }) : t.viewingCancelled({ customerName: a.name, propertyReference: a.propertyReference, when });
    const route = customerRoute(a);
    await enqueue(db, { ...route, message, entityType: "enquiry", entityId: a.enquiryId });
  });
}

/** An owner's submission: email the reference and tracking code, since the code is otherwise shown only once. */
export async function onSubmissionReceived(db: Db, s: { id: string; ownerName: string; ownerEmail: string | null; reference: string; accessCode: string }) {
  if (!s.ownerEmail) return;
  await safely("submission receipt", async () => {
    await enqueue(db, {
      channel: "email",
      to: s.ownerEmail!,
      message: t.submissionReceipt({ ownerName: s.ownerName, reference: s.reference, accessCode: s.accessCode, trackLink: `${siteSettings().url}/list-your-property/track` }),
      entityType: "owner_submission",
      entityId: s.id,
    });
  });
}
