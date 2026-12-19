/**
 * Message wording. Plain text only, UK English, short enough for SMS where a message can go by SMS.
 * Staff alerts carry a link to the staff page, never the customer's phone or email, so an alert
 * that reaches the wrong inbox gives nothing away.
 */
import { siteSettings } from "@/lib/site";

export type Rendered = { template: string; subject: string; body: string; sensitive: boolean };

const sign = () => `${siteSettings().name}`;

/** First name only, so messages stay friendly and short. */
const first = (name: string) => name.trim().split(/\s+/)[0] || "there";

export function enquiryForAgent(v: { agentName: string; reference: string; propertyReference: string | null; customerName: string; link: string }): Rendered {
  const about = v.propertyReference ? `about ${v.propertyReference}` : "about a property";
  return {
    template: "enquiry.new_for_agent",
    subject: `New enquiry ${v.reference} ${about}`,
    body: [
      `Hello ${first(v.agentName)},`,
      "",
      `${v.customerName} sent a new enquiry (${v.reference}) ${about}. It is assigned to you.`,
      "",
      `Open it here: ${v.link}`,
      "",
      sign(),
    ].join("\n"),
    sensitive: false,
  };
}

export function enquiryReceipt(v: { customerName: string; reference: string; propertyReference: string | null }): Rendered {
  const about = v.propertyReference ? ` about ${v.propertyReference}` : "";
  return {
    template: "enquiry.receipt",
    subject: `We have your enquiry ${v.reference}`,
    body: [
      `Hello ${first(v.customerName)},`,
      "",
      `Thank you for your enquiry${about}. Your reference is ${v.reference}. One of our team will be in touch soon.`,
      "",
      sign(),
    ].join("\n"),
    sensitive: false,
  };
}

export function viewingBooked(v: { customerName: string; propertyReference: string; when: string }): Rendered {
  return {
    template: "viewing.booked",
    subject: `Your viewing of ${v.propertyReference}`,
    body: `Hello ${first(v.customerName)}, your viewing of ${v.propertyReference} is booked for ${v.when}. Reply or call us if you need to change it. ${sign()}`,
    sensitive: false,
  };
}

export function viewingCancelled(v: { customerName: string; propertyReference: string; when: string }): Rendered {
  return {
    template: "viewing.cancelled",
    subject: `Your viewing of ${v.propertyReference} is cancelled`,
    body: `Hello ${first(v.customerName)}, your viewing of ${v.propertyReference} on ${v.when} has been cancelled. Please contact us to book another time. ${sign()}`,
    sensitive: false,
  };
}

export function submissionReceipt(v: { ownerName: string; reference: string; accessCode: string; trackLink: string }): Rendered {
  return {
    template: "submission.receipt",
    subject: `We have your property: ${v.reference}`,
    body: [
      `Hello ${first(v.ownerName)},`,
      "",
      `Thank you for sending us your property. Nothing is published until our team has spoken with you and checked the details.`,
      "",
      `Reference: ${v.reference}`,
      `Tracking code: ${v.accessCode}`,
      "",
      `Follow its progress here: ${v.trackLink}`,
      "Keep the code private. Anyone with it can see the status of your submission.",
      "",
      sign(),
    ].join("\n"),
    sensitive: true,
  };
}

export function passwordReset(v: { name: string; link: string; minutes: number }): Rendered {
  return {
    template: "password.reset",
    subject: "Set a new password",
    body: [
      `Hello ${first(v.name)},`,
      "",
      `Someone asked to set a new password for your ${sign()} account. If it was you, open this link within ${v.minutes} minutes:`,
      "",
      v.link,
      "",
      "The link works once. If you did not ask for this, ignore this email and your password stays as it is.",
      "",
      sign(),
    ].join("\n"),
    sensitive: true,
  };
}

export function passwordChanged(v: { name: string }): Rendered {
  return {
    template: "password.changed",
    subject: "Your password was changed",
    body: [
      `Hello ${first(v.name)},`,
      "",
      `The password for your ${sign()} account was just changed, and every device was signed out.`,
      "If this was not you, contact us straight away.",
      "",
      sign(),
    ].join("\n"),
    sensitive: false,
  };
}

export function confirmEmail(v: { name: string; link: string; hours: number }): Rendered {
  return {
    template: "email.confirm",
    subject: "Confirm your email address",
    body: [
      `Hello ${first(v.name)},`,
      "",
      `Please confirm this is your email address for your ${sign()} account. Open this link within ${v.hours} hours:`,
      "",
      v.link,
      "",
      "If you did not make an account with us, ignore this email.",
      "",
      sign(),
    ].join("\n"),
    sensitive: true,
  };
}

export function searchAlert(v: { name: string; label: string; items: { title: string; price: string | null; place: string; link: string }[]; more: number; manageLink: string; stopLink: string }): Rendered {
  const n = v.items.length + v.more;
  return {
    template: "search.alert",
    subject: `${n} new ${n === 1 ? "property matches" : "properties match"} your search`,
    body: [
      `Hello ${first(v.name)},`,
      "",
      `New on our site for your search "${v.label}":`,
      "",
      ...v.items.flatMap((i) => [`${i.title}${i.price ? `, ${i.price}` : ""}${i.place ? ` (${i.place})` : ""}`, i.link, ""]),
      ...(v.more ? [`And ${v.more} more on the site.`, ""] : []),
      `Change your alerts: ${v.manageLink}`,
      `Stop this alert: ${v.stopLink}`,
      "",
      sign(),
    ].join("\n"),
    sensitive: false,
  };
}
