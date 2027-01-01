import { z } from 'zod';

const digestSchema = z.object({
  Sources: z
    .array(z.object({ Key: z.string(), Count: z.number().default(0), Unavailable: z.boolean().default(false) }))
    .nullish()
    .transform((sources) => sources ?? []),
});

export type RecordDigestSource = z.infer<typeof digestSchema>['Sources'][number];

/** The counts in a computed field's value (Core's serialized `ShiftLogDigest`), or null when there is no readable digest. */
export const parseRecordDigest = (value: string | null | undefined): RecordDigestSource[] | null => {
  if (!value) return null;

  try {
    const parsed = digestSchema.safeParse(JSON.parse(value));

    return parsed.success ? parsed.data.Sources : null;
  } catch {
    return null;
  }
};
