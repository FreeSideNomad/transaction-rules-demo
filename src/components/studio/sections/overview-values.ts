/** A whole number, or nothing at all, typed into a text cell. */
export const whole = (text: string) => /^\d+$/.test(text.trim()) ? Number(text.trim()) : undefined;

/** A whole-number setting typed into Overview: the number, null when cleared (the setting is removed), undefined when refused. */
export const settingNumber = (text: string): number | null | undefined => text.trim() === '' ? null : whole(text);
