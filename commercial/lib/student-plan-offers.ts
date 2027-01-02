/** One condition for the professional panel, the entry link and the page it opens: never a delivery
 * the student has no page to see, nor a link to a disabled page.
 * Presentation only; the database decides who may read or accept a delivery. */
export const studentPlanOffersEnabled=process.env.NEXT_PUBLIC_AURA_PLAN_OFFERS==='1'&&process.env.NEXT_PUBLIC_AURA_CONNECTED_STUDENT==='1'&&process.env.NEXT_PUBLIC_AURA_AUTHENTICATED_OVERVIEW==='1'&&process.env.NEXT_PUBLIC_AURA_PERSONAL_NUTRITION==='1'&&process.env.NEXT_PUBLIC_AURA_PRIVATE_DAILY_SESSION==='1'&&process.env.NEXT_PUBLIC_AURA_TODAY==='1'&&process.env.NEXT_PUBLIC_AURA_PERSONAL_PLAN==='1';
/** The warning about a withdrawn plan follows the page that shows the plan, not the delivery: switching the
 * delivery off must never hide it from a student who already accepted a plan. */
export const planSourceAlertEnabled=process.env.NEXT_PUBLIC_AURA_PERSONAL_NUTRITION==='1'&&process.env.NEXT_PUBLIC_AURA_PERSONAL_PLAN==='1';
/** Names an area of the page, never a person or a record. */
export const planAreaHash='#plano-alimentar';
