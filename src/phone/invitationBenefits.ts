import { startableProviders, type PhoneStatus } from './contracts';

export function invitationBenefits(status: PhoneStatus) {
  const benefits: string[] = [];
  if (!startableProviders(status).length || status.verified) return benefits;
  if (status.publicBadgeEnabled) benefits.push('Mostrá un distintivo de teléfono verificado en tu perfil.');
  if (status.activeMatchBonusMax > 0) benefits.push('Podés acceder a más matches activos, según el límite de confiabilidad de tu cuenta.');
  if (status.verifiedPhoneRankingBenefitAvailable) benefits.push('Podés priorizar personas con teléfono verificado.');
  return benefits;
}

type Owner = { readonly sessionGeneration: number };
const recent = new WeakMap<Owner, { generation: number; time: number; benefits: string[] }>();
export function recordPhoneBenefits(owner: Owner, generation: number, status?: PhoneStatus) {
  if (generation !== owner.sessionGeneration) return;
  if (status) recent.set(owner, { generation, time: Date.now(), benefits: invitationBenefits(status) });
  else recent.delete(owner);
}

export function takePhoneBenefits(owner: Owner) {
  const entry = recent.get(owner);
  recent.delete(owner);
  return entry && entry.generation === owner.sessionGeneration && Date.now() - entry.time < 30000 ? entry.benefits : undefined;
}
