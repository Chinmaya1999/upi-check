import { describe, expect, it } from 'vitest';
import { parseBankSms } from '../src';

// Realistic alert wording per bank (numbers are synthetic). Each row: sender, body, expected direction, expected amount, expected last4.
type Row = [sender: string, body: string, dir: 'debit' | 'credit', amount: string, last4: string | null];
const T = Date.parse('2026-11-04T12:00:00+05:30');
const CASES: Row[] = [
  ['AX-HDFCBK', 'Sent Rs.120.00 From HDFC Bank A/C *1234 To ZOMATO On 04/11/26 Ref 412345678903 Not You? Call 18002586161', 'debit', '120.00', '1234'],
  ['AX-HDFCBK', 'Credit Alert! Rs.5000.00 credited to HDFC Bank A/c XX1234 on 05-11-26 from VPA abc@okhdfcbank (UPI 412345678904)', 'credit', '5000.00', '1234'],
  ['AX-HDFCBK', 'Rs.2500.00 spent on HDFC Bank Card x1234 at AMAZON on 2026-11-04:10:20:30. Avl Lmt Rs.50000', 'debit', '2500.00', '1234'],
  ['VM-SBIUPI', 'Dear UPI user A/C X1234 debited by 150.0 on date 04Nov26 trf to RAHUL Refno 412345678905 If not u? call 1800111109-SBI', 'debit', '150.0', '1234'],
  ['VM-SBIUPI', 'Dear UPI user A/C X1234 credited by Rs.500.00 on date 04Nov26 trf from PRIYA Refno 412345678906 -SBI', 'credit', '500.00', '1234'],
  ['AD-SBIINB', 'Dear Customer, Your A/c XXXXXX1234 is debited by Rs.2,000.00 on 04Nov26 by ATM Cash Withdrawal. -SBI', 'debit', '2000.00', '1234'],
  ['VK-ICICIT', 'ICICI Bank Acct XX123 debited for Rs 250.00 on 04-Nov-26; ZOMATO credited. UPI:412345678907. Call 18002662 for dispute.', 'debit', '250.00', '123'],
  ['VK-ICICIT', 'ICICI Bank Acct XX123 credited with Rs 1,000.00 on 04-Nov-26 from RAHUL. UPI:412345678908. Call 18002662 for dispute.', 'credit', '1000.00', '123'],
  ['AX-AXISBK', 'INR 300.00 debited from A/c no. XX1234 on 04-11-26 18:20:30 UPI/P2M/412345678909/SWIGGY. Not you? Call 18001035577', 'debit', '300.00', '1234'],
  ['AX-AXISBK', 'INR 700.00 credited to A/c no. XX1234 on 04-11-26 18:20:30 UPI/P2A/412345678910/PRIYA. Axis Bank', 'credit', '700.00', '1234'],
  ['VM-KOTAKB', 'Sent Rs.100.00 from Kotak Bank AC X1234 to abc@ybl on 04-11-26.UPI Ref 412345678911. Not you, https://kotak.com/KBANKT/Fraud', 'debit', '100.00', '1234'],
  ['VM-KOTAKB', 'Received Rs.200.00 in your Kotak Bank AC X1234 from xyz@ybl on 04-11-26.UPI Ref:412345678912.', 'credit', '200.00', '1234'],
  ['AD-PNBSMS', 'A/c XX1234 debited INR 100.00 Dt 04-11-26 18:20 trf to RAHUL Ref 412345678913 -PNB', 'debit', '100.00', '1234'],
  ['AD-BOBSMS', 'Rs.100.00 Dr. from A/C XXXXXX1234 and Cr. to abc@upi. Ref:412345678914. AvlBal Rs.1000(2026:11:04 18:20:30) -BOB', 'debit', '100.00', '1234'],
  ['AD-BOBSMS', 'Rs.350.00 Cr. to A/C XXXXXX1234 on 04-11-26 from xyz@upi Ref:412345678915 -BOB', 'credit', '350.00', '1234'],
  ['AD-CANBNK', 'An amount of INR 100.00 has been DEBITED to your account XX1234 on 04/11/2026. Total Avail.bal INR 5,000.00. Canara Bank', 'debit', '100.00', '1234'],
  ['AD-CANBNK', 'An amount of INR 500.00 has been CREDITED to your account XX1234 on 04/11/2026. Total Avail.bal INR 5,500.00. Canara Bank', 'credit', '500.00', '1234'],
  ['AD-UBINBK', 'A/c *1234 Debited for Rs:100.00 on 04-11-2026 18:20:30 by Mob Bk ref no 412345678916 Avl Bal Rs:1000.00 -Union Bank of India', 'debit', '100.00', '1234'],
  ['AD-UBINBK', 'A/c *1234 Credited for Rs:900.00 on 04-11-2026 18:20:30 by Mob Bk ref no 412345678917 Avl Bal Rs:1900.00 -Union Bank of India', 'credit', '900.00', '1234'],
  ['VK-IDFCFB', 'Your A/C XX1234 is debited by INR 100.00 on 04-11-26 for UPI txn to RAHUL. Ref 412345678918. Bal INR 900.00', 'debit', '100.00', '1234'],
  ['VK-YESBNK', 'Rs.100.00 debited from a/c XX1234 on 04-11-26 to VPA x@ybl (UPI Ref 412345678919). Not you? Call 18001200', 'debit', '100.00', '1234'],
  ['VK-INDBNK', 'Your a/c no. XXXXXXX1234 is credited by Rs.400.00 on 04-11-26 by a/c linked to mobile 98XXXXX210 (IMPS Ref no 412345678920).', 'credit', '400.00', '1234'],
  ['AD-FEDBNK', 'Rs 100.00 debited from your A/c XX1234 on 04-11-26 UPI Ref 412345678921 -Federal Bank', 'debit', '100.00', '1234'],
  ['AD-IDBIBK', 'Your A/c XX1234 has been debited by Rs.100.00 on 04-NOV-26 trf to RAHUL. Ref 412345678922 -IDBI Bank', 'debit', '100.00', '1234'],
  ['AD-AUBANK', 'Rs.100.00 debited from your AU Bank A/c XX1234 on 04-11-26 via UPI. Ref No 412345678923', 'debit', '100.00', '1234'],
  ['VK-AIRBNK', 'Rs.100.00 debited from your Airtel Payments Bank a/c XX1234 on 04-11-26. UPI Ref 412345678924', 'debit', '100.00', '1234'],
  ['JD-PAYTMB', 'Rs 100 paid from Paytm Payments Bank a/c XX1234 to RAHUL on 04-11-26. UPI Ref 412345678925', 'debit', '100', '1234'],
  ['VM-SBICRD', 'Rs.1,234.00 spent on your SBI Card XX1234 at AMAZON on 04-11-26. Avl limit Rs.50000', 'debit', '1234.00', '1234'],
  ['VM-ICICIB', 'INR 4,500.00 spent using ICICI Bank Card XX1234 on 04-Nov-26 on FLIPKART. Avl Limit: INR 90,000.00', 'debit', '4500.00', '1234'],
  ['AX-HDFCBK', 'Refund of Rs.299.00 credited to HDFC Bank A/c XX1234 on 04-11-26 (UPI Ref 412345678926)', 'credit', '299.00', '1234'],
  ['AX-HDFCBK', 'Rs.5000.00 withdrawn from HDFC Bank A/c XX1234 at ATM on 04-11-26', 'debit', '5000.00', '1234'],
];

// Anything below must NEVER be counted as a transaction.
const NOT_GENUINE: [string, string][] = [
  ['AX-HDFCBK', '123456 is your OTP for transaction of Rs.500.00 at AMAZON. Do not share. -HDFC Bank'],
  ['VM-SBIUPI', 'Your A/c XX1234 will be debited Rs.500 on 05-11-26 for EMI. Maintain balance.'],
  ['AX-AXISBK', 'Congratulations! You are pre-approved for a personal loan up to Rs.5,00,000. Apply now https://bit.ly/x'],
  ['AD-CANBNK', 'Get Rs.500 cashback on UPI payment. Use code SAVE500. T&C apply'],
  ['VK-ICICIT', 'Rs.100.00 debit request from abc@ybl failed. Money not debited.'],
  ['AX-HDFCBK', 'Your credit card statement of Rs.12,345.00 is due on 20-Nov-26. Minimum due Rs.617.00'],
  ['VM-KOTAKB', 'Dear customer, Rs.100.00 payment declined at MERCHANT for card x1234'],
];

describe('bank SMS formats (what each bank\'s debit / credit alert looks like)', () => {
  for (const [sender, body, dir, amount, last4] of CASES) {
    it(`${sender}: ${body.slice(0, 55)}…`, () => {
      const r = parseBankSms({ id: 1, address: sender, body, date: T });
      expect(r, 'should be recognised as a genuine transaction').not.toBeNull();
      expect(r!.direction).toBe(dir);
      expect(Number(r!.amount)).toBeCloseTo(Number(amount), 2);
      if (last4) expect(r!.accountId.endsWith(`:${last4}`)).toBe(true);
    });
  }
  for (const [sender, body] of NOT_GENUINE) {
    it(`ignores: ${body.slice(0, 55)}…`, () => expect(parseBankSms({ id: 2, address: sender, body, date: T })).toBeNull());
  }
});

import { extractMerchant } from '../src';
describe('merchant label for alerts without a payee', () => {
  it('Airtel-style alert (no payee) is labelled by what happened, not by raw SMS text', () => {
    const body = 'Rs. 40.00 debited from Airtel Payments Bank a/c Txn ID 635096046558 Bal:226.60 Call 180023400 for help';
    expect(extractMerchant(body, 'debit')).toBe('Bank debit');
    expect(extractMerchant('Rs. 40.00 credited to Airtel Payments Bank a/c Txn ID 635096046558', 'credit')).toBe('Money received');
  });
  it('takes the name after "trf to" / "from" when the SMS has one', () => {
    expect(extractMerchant('A/c XX1234 debited INR 100.00 Dt 04-11-26 18:20 trf to RAHUL Ref 412345678913 -PNB', 'debit')).toBe('Rahul');
    expect(extractMerchant('Acct XX123 credited with Rs 1,000.00 on 04-Nov-26 from PRIYA. UPI:412345678908', 'credit')).toBe('Priya');
  });
});

import { categorize } from '../src';
describe('categories for unlisted payees', () => {
  it('UPI payment to a person is a transfer, not "needs review"', () => {
    expect(categorize('Rahul Kumar', 'UPI/412345678901/Rahul Kumar/rahul@ybl', 'debit')).toEqual({ categoryId: 'transfer', needsReview: false });
  });
  it('UPI payment to a shop-like name still needs review', () => {
    expect(categorize('Sri Lakshmi Stores', 'UPI/412345678901/Sri Lakshmi Stores/x@ybl', 'debit').needsReview).toBe(true);
  });
  it('unmatched credit is income; payee-less debit still needs review', () => {
    expect(categorize('Money received', 'Rs. 500 credited', 'credit').categoryId).toBe('income');
    expect(categorize('Bank debit', 'Rs. 40 debited from a/c', 'debit').needsReview).toBe(true);
  });
});

describe('EMI / SIP / salary categories', () => {
  it('categorises loan, SIP and salary alerts', () => {
    expect(categorize('Bank debit', 'Rs 12,450 debited for EMI Loan A/c 4455 Bajaj Finserv', 'debit').categoryId).toBe('emi');
    expect(categorize('Bank debit', 'ACH D- HDFC LTD-LOAN 9988 Rs 25,000', 'debit').categoryId).toBe('emi');
    expect(categorize('Groww', 'UPI/1234/GROWW SIP/groww@icici', 'debit').categoryId).toBe('sip');
    expect(categorize('Bank debit', 'Rs 5000 debited towards SIP Nippon India Mutual Fund', 'debit').categoryId).toBe('sip');
    expect(categorize('Money received', 'Rs 85,000 credited. NEFT-ACME TECH-SALARY NOV', 'credit').categoryId).toBe('salary');
    expect(categorize('Bank debit', 'salary advance repayment to Ravi', 'debit').categoryId).not.toBe('salary');
  });
});
