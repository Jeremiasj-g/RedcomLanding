import type { VendoRequest } from './types';

export type VendoDeviceSource = Pick<VendoRequest, 'id' | 'branch_code' | 'branch_name' | 'first_name' | 'last_name' | 'imei' | 'phone' | 'vendor_email'>;
export type VendoDeviceMovement = VendoDeviceSource & Pick<VendoRequest, 'movement_type' | 'status' | 'deletion_requested_at' | 'created_at'>;

export function normalizeVendoBranch(value: unknown) {
  return String(value ?? '').trim().toLowerCase();
}

export function assignedVendoBranches(values: readonly unknown[]) {
  return [...new Set(values.map(normalizeVendoBranch).filter(Boolean))].sort();
}

function normalizeDevice(value: unknown) {
  return String(value ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
}

export function deviceKey(request: VendoDeviceSource) {
  const imei = normalizeDevice(request.imei);
  if (imei) return 'imei:' + imei;
  return 'vendor:' + [normalizeDevice(request.vendor_email), normalizeDevice(request.phone).replace(/\D/g, ''), normalizeDevice(request.branch_code), normalizeDevice(request.first_name + ' ' + request.last_name)].join('|');
}

/** Latest non-rejected, non-deletion-pending movement per device within the assigned branches. */
export function activeVendoDevices(rows: readonly VendoDeviceMovement[], branchCodes: readonly string[]): VendoDeviceSource[] {
  const allowed = new Set(assignedVendoBranches(branchCodes));
  const seen = new Set<string>();
  const devices: VendoDeviceSource[] = [];
  for (const row of [...rows].sort((a,b) => b.created_at.localeCompare(a.created_at) || b.id.localeCompare(a.id))) {
    if (!allowed.has(normalizeVendoBranch(row.branch_code)) || row.status === 'rejected' || row.deletion_requested_at) continue;
    const key = deviceKey(row);
    if (seen.has(key)) continue;
    seen.add(key);
    if (row.movement_type !== 'alta') continue;
    const { id, branch_code, branch_name, first_name, last_name, imei, phone, vendor_email } = row;
    devices.push({ id, branch_code, branch_name, first_name, last_name, imei, phone, vendor_email });
  }
  return devices;
}
