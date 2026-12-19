export const TENANCY_STATUSES = ["active", "renewed", "ended"] as const;
export type TenancyStatus = (typeof TENANCY_STATUSES)[number];
export const TENANCY_STATUS_LABELS: Record<TenancyStatus, string> = { active: "Active", renewed: "Renewed", ended: "Ended" };

/** How far ahead the team is warned that a tenancy is ending, so there is time to renew or re-let. */
export const ENDING_SOON_DAYS = 90;

/** How far ahead the team is shown that a tenant's next rent is due. */
export const RENT_DUE_SOON_DAYS = 30;
