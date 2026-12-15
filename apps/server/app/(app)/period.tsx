"use client";

import { useRouter } from "next/navigation";
import { SegmentedControl } from "../../components/SegmentedControl";

/** Period toggle; the choice lives in the URL (?days=), so it survives a reload and can be shared. */
export function Period({ path, options, value }: { path: string; options: readonly number[]; value: number }) {
  const router = useRouter();
  return <SegmentedControl label="Period" options={options.map((d) => ({ value: d, label: `${d} days` }))} value={value} onChange={(d) => router.push(`${path}?days=${d}`)} />;
}
