// View: how VIP contacts are shaped for answers.

export const dto = (c: any) => ({
  id: c.id,
  name: c.name,
  phone: c.phone,
  title: c.title,
  department: c.department,
  note: c.note,
  consentAt: c.consentAt,
  consentMethod: c.consentMethod,
  optedOutAt: c.optedOutAt,
  canReceive: !!c.consentAt && !c.optedOutAt,
});
