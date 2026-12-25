import {
  Banknote,
  Briefcase,
  Building,
  Car,
  Clapperboard,
  Coins,
  Gift,
  GraduationCap,
  HeartPulse,
  Laptop,
  ReceiptText,
  Shapes,
  ShoppingBag,
  Store,
  TrendingUp,
  Utensils,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';

interface CategoryMeta {
  icon: LucideIcon;
  tone: string;
}

const RULES: Array<{ re: RegExp; icon: LucideIcon; tone: string }> = [
  { re: /food|grocer|restaurant|cafe|coffee|snack|dining|swiggy|zomato/i, icon: Utensils, tone: 'tone-coral' },
  { re: /bill|rent|util|electric|water|wifi|internet|recharge|gas|emi|insurance|tax/i, icon: ReceiptText, tone: 'tone-amber' },
  { re: /travel|transport|fuel|petrol|cab|auto|metro|flight|train|bus|uber|ola/i, icon: Car, tone: 'tone-blue' },
  { re: /shop|cloth|fashion|amazon|flipkart|myntra|electronics|mall/i, icon: ShoppingBag, tone: 'tone-pink' },
  { re: /health|medical|doctor|pharma|hospital|gym|fitness|dental/i, icon: HeartPulse, tone: 'tone-mint' },
  { re: /entertain|movie|netflix|spotify|game|concert|ott|subscription/i, icon: Clapperboard, tone: 'tone-violet' },
  { re: /educat|course|book|tuition|school|college|exam|learn/i, icon: GraduationCap, tone: 'tone-teal' },
  { re: /salary|payroll|stipend|wage/i, icon: Briefcase, tone: 'tone-mint' },
  { re: /freelanc|client|consult|contract/i, icon: Laptop, tone: 'tone-blue' },
  { re: /business|invoice|sales|vendor/i, icon: Store, tone: 'tone-amber' },
  { re: /invest|dividend|interest|mutual|stock|equity|crypto/i, icon: TrendingUp, tone: 'tone-violet' },
  { re: /rental|landlord|lease/i, icon: Building, tone: 'tone-sand' },
  { re: /cashback|reward|refund/i, icon: Coins, tone: 'tone-amber' },
  { re: /gift|bonus|family/i, icon: Gift, tone: 'tone-pink' },
  { re: /income|credited|deposit/i, icon: Banknote, tone: 'tone-mint' },
];

const FALLBACK_TONES = ['tone-sand', 'tone-coral', 'tone-teal', 'tone-blue', 'tone-amber', 'tone-violet'];

function hashString(value: string): number {
  let hash = 0;
  for (let i = 0; i < value.length; i += 1) {
    hash = (hash * 31 + value.charCodeAt(i)) | 0;
  }
  return Math.abs(hash);
}

export function getCategoryMeta(category: string | null | undefined): CategoryMeta {
  const label = String(category || 'Other').trim() || 'Other';
  for (const rule of RULES) {
    if (rule.re.test(label)) return { icon: rule.icon, tone: rule.tone };
  }
  return {
    icon: Shapes,
    tone: FALLBACK_TONES[hashString(label.toLowerCase()) % FALLBACK_TONES.length],
  };
}

export function categoryTone(category: string | null | undefined): string {
  return getCategoryMeta(category).tone;
}
