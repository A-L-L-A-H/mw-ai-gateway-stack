/** UI currency formatter: Intl.NumberFormat with id-ID grouping. */
const idrFormatter = new Intl.NumberFormat('id-ID', { maximumFractionDigits: 0 });

export function formatIdr(value: number | bigint): string {
  const amount = typeof value === 'bigint' ? Number(value) : value;
  return `Rp ${idrFormatter.format(amount)}`;
}
