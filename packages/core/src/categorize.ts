export interface Category { id: string; label: string; icon: string; color: string }

export const CATEGORIES: Category[] = [
  { id: 'food', label: 'Food & Dining', icon: 'restaurant', color: '#F59F00' },
  { id: 'groceries', label: 'Groceries', icon: 'basket', color: '#40C057' },
  { id: 'transport', label: 'Transport', icon: 'car', color: '#339AF0' },
  { id: 'shopping', label: 'Shopping', icon: 'bag', color: '#CC5DE8' },
  { id: 'bills', label: 'Bills & Utilities', icon: 'flash', color: '#20C997' },
  { id: 'entertainment', label: 'Entertainment', icon: 'film', color: '#FF6B6B' },
  { id: 'health', label: 'Health', icon: 'medkit', color: '#F06595' },
  { id: 'travel', label: 'Travel', icon: 'airplane', color: '#5C7CFA' },
  { id: 'rent', label: 'Rent & Housing', icon: 'home', color: '#868E96' },
  { id: 'emi', label: 'EMI & Loans', icon: 'card', color: '#E8590C' },
  { id: 'sip', label: 'SIP & Investments', icon: 'trending-up', color: '#7048E8' },
  { id: 'salary', label: 'Salary', icon: 'briefcase', color: '#0CA678' },
  { id: 'income', label: 'Income', icon: 'cash', color: '#12B886' },
  { id: 'transfer', label: 'Transfers', icon: 'swap-horizontal', color: '#748FFC' },
  { id: 'uncategorized', label: 'Needs review', icon: 'help-circle', color: '#ADB5BD' },
];

const RULES: [RegExp, string][] = [
  // Salary (credits only; a debit mentioning salary falls through below).
  [/salary|payroll|\bsal\b|\bsal credit|stipend|wages/i, 'salary'],
  // Loan instalments: EMI, NACH/ECS/ACH auto-debits for loans, known lenders.
  [/\bemi\b|loan|\bnach|\becs\b|\bach\b|bajaj ?fin|bajaj ?finserv|hdfc ?ltd|tata ?capital|home ?credit|moneyview|kreditbee|fullerton|muthoot|manappuram|hero ?fincorp|piramal|poonawalla|lendingkart|zestmoney|cred ?club/i, 'emi'],
  // SIPs and investments.
  [/\bsip\b|mutual ?fund|\bmf\b|groww|zerodha|kuvera|coin by|\bnps\b|indian clearing|\biccl\b|bse ?star|nippon|axis ?mf|sbi ?mf|hdfc ?mf|icici ?pru|mirae|parag ?parikh|upstox|angel ?one|smallcase|et ?money|\bppf\b|recurring deposit|\brd\b/i, 'sip'],
  [/swiggy|zomato|dominos|domino's|mcdonald|kfc|starbucks|cafe|restaurant|biryani|pizza|bakery|\bchai(?:point|wala)?\b|chaayos/i, 'food'],
  [/bigbasket|blinkit|zepto|dmart|grofers|instamart|reliance fresh|grocery|kirana|vegetable/i, 'groceries'],
  [/uber|\bola(?:cabs|money)?\b|rapido|irctc|metro|fastag|petrol|fuel|indian oil|hpcl|bpcl|parking/i, 'transport'],
  [/amazon|flipkart|myntra|ajio|meesho|nykaa|croma|decathlon/i, 'shopping'],
  [/electricity|bescom|tneb|bsnl|airtel|jio|vodafone|\bvi\b|recharge|broadband|\b(?:hp|bharat)?gas\b|water bill|dth|tata play|insurance|\blic\b/i, 'bills'],
  [/netflix|spotify|hotstar|prime video|bookmyshow|pvr|inox|youtube|gaming/i, 'entertainment'],
  [/pharmacy|apollo|medplus|1mg|pharmeasy|hospital|clinic|diagnostic|\blabs?\b|pathlabs?|doctor/i, 'health'],
  [/makemytrip|goibibo|indigo|air india|\boyo\b|airbnb|booking\.com|redbus/i, 'travel'],
  [/\brent(?:al)?\b|landlord|maintenance|society/i, 'rent'],
  [/salary|payroll|interest credit|dividend|stipend/i, 'income'],
];

const BUSINESS_WORDS = /\b(store|stores|mart|enterprise|enterprises|traders|trading|pvt|ltd|llp|services|service|shop|medical|medicals|hotel|restaurant|cafe|bakery|sweets|foods|food|agency|general|fuel|petrol|pump|mobile|mobiles|electronics|electricals|hardware|garage|clinic|hospital|school|college|travels|tours|studio|salon|parlour|gym|wholesale|supermarket|kirana|dairy|bazaar|bazar|market|centre|center|corporation|company|co|industries|solutions|technologies|systems|digital|online|pay|payments|bank|recharge)\b/i;
/** One to three alphabetic words and nothing that sounds like a business. */
function looksLikePerson(name: string): boolean {
  const n = name.trim();
  return /^[A-Za-z][A-Za-z.' ]{1,30}$/.test(n) && n.split(/\s+/).length <= 3 && !BUSINESS_WORDS.test(n);
}

export function categorize(merchant: string, narration: string, direction: 'debit' | 'credit'): { categoryId: string; needsReview: boolean } {
  // "Airtel Payments Bank" is the user's bank, not an Airtel phone bill.
  const hay = `${merchant} ${narration}`.replace(/\b(?:airtel|jio|paytm|fino|india post) payments? bank\b/gi, ' ');
  for (const [re, id] of RULES) {
    if (re.test(hay)) {
      // A salary rule must not tag an outgoing payment as income.
      if ((id === 'income' || id === 'salary') && direction === 'debit') continue;
      // An EMI/SIP *credit* (refund, redemption) is not a spend category.
      if ((id === 'emi' || id === 'sip') && direction === 'credit') continue;
      return { categoryId: id, needsReview: false };
    }
  }
  // Money received from someone with no other signal is income (refunds are handled separately by the engine).
  if (direction === 'credit') return { categoryId: 'income', needsReview: false };
  // A UPI payment to what looks like a person ("Rahul Kumar", no shop words, no digits) is a transfer, not a purchase.
  if (/^UPI[/-]/i.test(narration) && looksLikePerson(merchant)) return { categoryId: 'transfer', needsReview: false };
  // Unknown merchants are flagged for review, never guessed.
  return { categoryId: 'uncategorized', needsReview: true };
}
