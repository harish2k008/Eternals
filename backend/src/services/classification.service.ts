import { isDocumentType, type DocumentTypeName } from '../config/extractionSchemas.js';
import type { AiClassificationResponse } from '../types/index.js';

export const CLASSIFICATION_REVIEW_THRESHOLD = 70;

interface IndicatorRule {
  id: string;
  label: string;
  pattern: RegExp;
  weight: number;
  strong?: boolean;
}

interface CategoryRuleSet {
  type: Exclude<DocumentTypeName, 'Other'>;
  rules: IndicatorRule[];
  /** Minimum weighted score AND minimum distinct indicator matches to treat as a strong signal. */
  minScore: number;
  minMatches: number;
  minStrongMatches: number;
}

const CATEGORY_RULES: CategoryRuleSet[] = [
  {
    type: 'Invoice',
    minScore: 4.5,
    minMatches: 3,
    minStrongMatches: 1,
    rules: [
      { id: 'invoice_title', label: 'Invoice heading', pattern: /\b(tax\s+invoice|commercial\s+invoice|proforma\s+invoice|invoice)\b/i, weight: 2.2, strong: true },
      { id: 'invoice_number', label: 'Invoice Number', pattern: /\b(invoice\s*(no\.?|number|#)|inv\s*(no\.?|#))\s*[:#-]?\s*[a-z0-9]/i, weight: 2.2, strong: true },
      { id: 'bill_to', label: 'Bill To', pattern: /\b(bill\s+to|billed\s+to)\b/i, weight: 1.6, strong: true },
      { id: 'ship_to', label: 'Ship To', pattern: /\bship\s+to\b/i, weight: 0.9 },
      { id: 'subtotal', label: 'Subtotal', pattern: /\bsub[\s-]?total\b/i, weight: 1.3 },
      { id: 'tax', label: 'Tax / GST / VAT', pattern: /\b(gstin|gst\s*(amount|@|\d)|cgst|sgst|igst|vat|sales\s+tax|tax\s+amount)\b/i, weight: 1.3 },
      { id: 'total_due', label: 'Total Amount / Due', pattern: /\b(total\s+(due|amount|payable)|amount\s+due|grand\s+total|balance\s+due)\b/i, weight: 1.4 },
      { id: 'due_date', label: 'Due Date', pattern: /\bdue\s+date\b/i, weight: 1.1 },
      { id: 'payment_terms', label: 'Payment Terms', pattern: /\b(payment\s+terms|net\s+\d+|due\s+on\s+receipt)\b/i, weight: 1.1 },
      { id: 'vendor_info', label: 'Vendor / Supplier info', pattern: /\b(remit\s+to|vendor\s+(name|id|gstin)|supplier\s+details|bank\s+details|wire\s+transfer)\b/i, weight: 1.0 },
    ],
  },
  {
    type: 'Certificate',
    minScore: 4.0,
    minMatches: 3,
    minStrongMatches: 1,
    rules: [
      { id: 'cert_title', label: 'Certificate heading', pattern: /\b(certificate\s+of\s+(completion|achievement|participation|attendance|excellence|appreciation|compliance|incorporation|registration|insurance|training)|bonafide\s+certificate|bona\s+fide\s+certificate|student\s+certificate|conduct\s+certificate|character\s+certificate|transfer\s+certificate|study\s+certificate|school\s+certificate|certifies\s+that|this\s+is\s+to\s+certify|hereby\s+certif(?:y|ies))\b/i, weight: 2.8, strong: true },
      { id: 'cert_word', label: 'Certificate reference', pattern: /\bcertificate\b/i, weight: 1.2 },
      { id: 'cert_number', label: 'Certificate Number', pattern: /\b(certificate|cert|credential|license|licence)\s*(no\.?|number|id|#)\s*[:#-]?\s*[a-z0-9]/i, weight: 2.2, strong: true },
      { id: 'awarded_to', label: 'Recipient Name', pattern: /\b(awarded\s+to|presented\s+to|conferred\s+(upon|to)|recipient\s+name|certificate\s+holder)\b/i, weight: 1.8, strong: true },
      { id: 'issuing_org', label: 'Issuing Organization', pattern: /\b(issuing\s+(organization|organisation|authority|body)|issued\s+by|accredited\s+by)\b/i, weight: 1.5 },
      { id: 'issue_date', label: 'Date of Issue', pattern: /\b(date\s+of\s+issue|issued\s+on|issue\s+date|date\s+awarded)\b/i, weight: 1.2 },
      { id: 'expiry_date', label: 'Expiry Date', pattern: /\b(expiry\s+date|expiration\s+date|valid\s+(until|thru|through|upto|up\s+to))\b/i, weight: 1.2 },
      { id: 'qualification', label: 'Qualification / Course', pattern: /\b(successfully\s+completed|has\s+completed|course\s+name|program|qualification|iso\s+\d{4,5}|diploma|accreditation)\b/i, weight: 1.6 },
      { id: 'authorized_sig', label: 'Authorized Signature', pattern: /\b(authoriz(?:ed)|authorised)\s+signat(?:ure|ory)|sealed\s+and\s+signed|verification\s+(url|code|id)\b/i, weight: 1.4 },
    ],
  },
  {
    type: 'Receipt',
    minScore: 4.0,
    minMatches: 3,
    minStrongMatches: 1,
    rules: [
      { id: 'receipt_title', label: 'Receipt heading', pattern: /\b(payment\s+receipt|sales\s+receipt|official\s+receipt|cash\s+receipt|receipt)\b/i, weight: 2.2, strong: true },
      { id: 'receipt_number', label: 'Receipt Number', pattern: /\b(receipt\s*(no\.?|number|#)|transaction\s*(id|no\.?|#))\s*[:#-]?\s*[a-z0-9]/i, weight: 2.0, strong: true },
      { id: 'amount_paid', label: 'Amount Paid', pattern: /\b(amount\s+paid|total\s+paid|payment\s+received|received\s+with\s+thanks)\b/i, weight: 1.8, strong: true },
      { id: 'payment_method', label: 'Payment Method', pattern: /\b(payment\s+method|paid\s+(via|by)|credit\s+card|debit\s+card|cash\s+tendered|change\s+due|upi\s+ref)\b/i, weight: 1.4 },
      { id: 'thank_you', label: 'Purchase acknowledgment', pattern: /\b(thank\s+you\s+for\s+your\s+(purchase|payment|order|business))\b/i, weight: 1.3 },
    ],
  },
  {
    type: 'Purchase Order',
    minScore: 4.2,
    minMatches: 3,
    minStrongMatches: 1,
    rules: [
      { id: 'po_title', label: 'Purchase Order heading', pattern: /\bpurchase\s+order\b/i, weight: 2.8, strong: true },
      { id: 'po_number', label: 'PO Number', pattern: /\b(p\.?o\.?\s*(no\.?|number|#)|purchase\s+order\s*(no\.?|#))\s*[:#-]?\s*[a-z0-9]/i, weight: 2.4, strong: true },
      { id: 'order_date', label: 'Order / Delivery Date', pattern: /\b(order\s+date|delivery\s+date|ship\s+date|requested\s+by)\b/i, weight: 1.2 },
      { id: 'ship_to', label: 'Ship To', pattern: /\b(ship\s+to|deliver\s+to)\b/i, weight: 1.1 },
      { id: 'line_items', label: 'Order line items', pattern: /\b(unit\s+price|qty|quantity|item\s+code|sku)\b/i, weight: 1.1 },
      { id: 'buyer', label: 'Authorized Buyer', pattern: /\b(authorized\s+buyer|requisitioner|vendor\s+code)\b/i, weight: 1.2 },
    ],
  },
  {
    type: 'Bank Statement',
    minScore: 4.2,
    minMatches: 3,
    minStrongMatches: 1,
    rules: [
      { id: 'bank_title', label: 'Bank Statement heading', pattern: /\b(bank\s+statement|account\s+statement|statement\s+of\s+account)\b/i, weight: 2.8, strong: true },
      { id: 'balances', label: 'Opening/Closing balance', pattern: /\b(opening\s+balance|closing\s+balance|beginning\s+balance|ending\s+balance)\b/i, weight: 2.0, strong: true },
      { id: 'statement_period', label: 'Statement Period', pattern: /\b(statement\s+period|period\s+covered)\b/i, weight: 1.4 },
      { id: 'transactions', label: 'Debits / Credits', pattern: /\b(debits?|credits?|withdrawals?|deposits?|running\s+balance)\b/i, weight: 1.3 },
      { id: 'bank_codes', label: 'Bank routing identifiers', pattern: /\b(ifsc|iban|swift\s+code|routing\s+number|sort\s+code|account\s*(no\.?|number))\b/i, weight: 1.3 },
    ],
  },
  {
    type: 'Identity Document',
    minScore: 4.2,
    minMatches: 3,
    minStrongMatches: 1,
    rules: [
      { id: 'id_title', label: 'Identity document heading', pattern: /\b(passport|driver'?s?\s+licen[cs]e|driving\s+licen[cs]e|national\s+id|identity\s+card|aadhaar|permanent\s+account\s+number|voter\s+id)\b/i, weight: 2.6, strong: true },
      { id: 'dob', label: 'Date of Birth', pattern: /\b(date\s+of\s+birth|d\.?o\.?b\.?|birth\s+date)\b/i, weight: 1.6, strong: true },
      { id: 'nationality', label: 'Nationality / Place of birth', pattern: /\b(nationality|place\s+of\s+(birth|issue)|citizenship|country\s+code)\b/i, weight: 1.4 },
      { id: 'id_num', label: 'Document / Passport number', pattern: /\b(passport\s*(no\.?|number)|id\s*(no\.?|number)|licen[cs]e\s*(no\.?|number)|pan\s+card)\b/i, weight: 1.8, strong: true },
      { id: 'expiry', label: 'Expiry date', pattern: /\b(date\s+of\s+expiry|expiry\s+date|expiration)\b/i, weight: 1.0 },
    ],
  },
  {
    type: 'Contract',
    minScore: 4.5,
    minMatches: 3,
    minStrongMatches: 1,
    rules: [
      { id: 'contract_title', label: 'Agreement heading', pattern: /\b(service\s+agreement|master\s+services\s+agreement|non[\s-]?disclosure\s+agreement|employment\s+agreement|lease\s+agreement|contract\s+agreement|terms\s+and\s+conditions|memorandum\s+of\s+understanding)\b/i, weight: 2.6, strong: true },
      { id: 'governing_law', label: 'Governing law', pattern: /\b(governing\s+law|jurisdiction|dispute\s+resolution|arbitration)\b/i, weight: 1.5, strong: true },
      { id: 'clauses', label: 'Legal clauses', pattern: /\b(indemnif(?:y|ication)|confidentiality|termination|force\s+majeure|severability|entire\s+agreement|liability)\b/i, weight: 1.4 },
      { id: 'parties', label: 'Contracting language', pattern: /\b(hereinafter|whereas|witnesseth|party\s+of\s+the\s+(first|second)\s+part|effective\s+date)\b/i, weight: 1.5 },
      { id: 'signatures', label: 'Signature blocks', pattern: /\b(in\s+witness\s+whereof|duly\s+authorized\s+representative|executed\s+by)\b/i, weight: 1.3 },
    ],
  },
  {
    type: 'Resume / CV',
    minScore: 4.0,
    minMatches: 3,
    minStrongMatches: 1,
    rules: [
      { id: 'cv_title', label: 'Resume / CV heading', pattern: /\b(curriculum\s+vitae|resume|cv)\b/i, weight: 2.0, strong: true },
      { id: 'experience', label: 'Work experience', pattern: /\b(work\s+experience|professional\s+experience|employment\s+history|career\s+history)\b/i, weight: 2.0, strong: true },
      { id: 'education', label: 'Education', pattern: /\b(education|academic\s+background|bachelor|master\s+of|b\.?tech|m\.?tech|university|gpa)\b/i, weight: 1.4 },
      { id: 'skills', label: 'Skills section', pattern: /\b(technical\s+skills|core\s+competencies|key\s+skills|skills\s*:)\b/i, weight: 1.5, strong: true },
      { id: 'projects', label: 'Projects / Certifications', pattern: /\b(projects|certifications|achievements|languages\s*:|references\s+available)\b/i, weight: 1.1 },
    ],
  },
  {
    type: 'Report',
    minScore: 4.0,
    minMatches: 3,
    minStrongMatches: 1,
    rules: [
      { id: 'report_title', label: 'Report heading', pattern: /\b(annual\s+report|quarterly\s+report|monthly\s+report|financial\s+report|audit\s+report|status\s+report|analysis\s+report|report)\b/i, weight: 1.8, strong: true },
      { id: 'exec_summary', label: 'Executive Summary', pattern: /\b(executive\s+summary|overview|introduction|methodology|findings|recommendations|conclusion)\b/i, weight: 1.6, strong: true },
      { id: 'period', label: 'Reporting period', pattern: /\b(reporting\s+period|fiscal\s+year|q[1-4]\s+\d{4}|prepared\s+by|prepared\s+for)\b/i, weight: 1.4 },
      { id: 'metrics', label: 'Analytical metrics', pattern: /\b(variance|year[\s-]?over[\s-]?year|yoy|kpi|benchmark|table\s+of\s+contents)\b/i, weight: 1.3 },
    ],
  },
  {
    type: 'Form',
    minScore: 4.0,
    minMatches: 3,
    minStrongMatches: 1,
    rules: [
      { id: 'form_title', label: 'Form heading', pattern: /\b(application\s+form|registration\s+form|onboarding\s+form|declaration\s+form|mandate\s+form|intake\s+form|permission\s+letter|on[\s-]?duty\s+(?:letter|form|request)|leave\s+(?:letter|application|request)|attendance\s+request)\b/i, weight: 2.5, strong: true },
      { id: 'applicant', label: 'Applicant details', pattern: /\b(applicant\s+name|applicant\s+signature|date\s+of\s+application|form\s*(no\.?|number|id)|respected\s+(?:sir|madam|hod|principal)|head\s+of\s+the\s+department)\b/i, weight: 1.8, strong: true },
      { id: 'checkboxes', label: 'Form completion cues', pattern: /\b(please\s+tick|check\s+all\s+that\s+apply|fill\s+in\s+block\s+letters|office\s+use\s+only|i\s+hereby\s+declare|grant\s+(?:us|me)\s+(?:on[\s-]?duty|od|permission|leave)|kindly\s+approve)\b/i, weight: 1.6 },
    ],
  },
];

export interface CategoryScore {
  type: Exclude<DocumentTypeName, 'Other'>;
  score: number;
  maxPossible: number;
  normalized: number; // 0..100 heuristic confidence
  matchedIndicators: string[];
  strongMatches: number;
  qualifies: boolean;
}

export function evaluateDocumentIndicators(text: string): CategoryScore[] {
  const clean = text.trim();
  if (clean.length === 0) return [];

  return CATEGORY_RULES.map((category) => {
    const matchedIndicators: string[] = [];
    let score = 0;
    let strongMatches = 0;
    const maxPossible = category.rules.reduce((sum, r) => sum + r.weight, 0);

    for (const rule of category.rules) {
      if (rule.pattern.test(clean)) {
        score += rule.weight;
        matchedIndicators.push(rule.label);
        if (rule.strong) strongMatches += 1;
      }
    }

    const qualifies =
      score >= category.minScore &&
      matchedIndicators.length >= category.minMatches &&
      strongMatches >= category.minStrongMatches;

    // Scale confidence conservatively: strong qualifying match hits ~72-96.
    const ratio = maxPossible > 0 ? score / maxPossible : 0;
    const normalized = qualifies
      ? Math.min(96, Math.round((62 + ratio * 42) * 10) / 10)
      : Math.min(58, Math.round(ratio * 70 * 10) / 10);

    return {
      type: category.type,
      score: Math.round(score * 100) / 100,
      maxPossible: Math.round(maxPossible * 100) / 100,
      normalized,
      matchedIndicators,
      strongMatches,
      qualifies,
    };
  }).sort((a, b) => b.score - a.score);
}

export interface ClassificationDecision {
  documentType: DocumentTypeName;
  confidence: number;
  reason: string;
  source: 'ai' | 'rules' | 'hybrid';
  needsReview: boolean;
  aiPrediction: {
    documentType: DocumentTypeName;
    confidence: number;
    reasoning: string;
  } | null;
  topRuleMatch: {
    documentType: DocumentTypeName;
    score: number;
    normalized: number;
    matchedIndicators: string[];
    qualifies: boolean;
  } | null;
  indicatorsMatched: string[];
  conflictDetected: boolean;
}

export function resolveClassification(input: {
  text: string;
  ai: AiClassificationResponse | null;
}): ClassificationDecision {
  const scores = evaluateDocumentIndicators(input.text);
  const top = scores[0] ?? null;
  const second = scores[1] ?? null;
  const aiType: DocumentTypeName =
    input.ai && isDocumentType(input.ai.documentType) ? input.ai.documentType : 'Other';
  const aiConf = input.ai ? Math.round(Math.min(100, Math.max(0, input.ai.confidence)) * 10) / 10 : 0;
  const aiReason = input.ai?.reasoning?.trim() || input.ai?.summary?.trim() || '';

  const aiPrediction = input.ai
    ? { documentType: aiType, confidence: aiConf, reasoning: aiReason }
    : null;
  const topRuleMatch = top
    ? {
        documentType: top.type,
        score: top.score,
        normalized: top.normalized,
        matchedIndicators: top.matchedIndicators,
        qualifies: top.qualifies,
      }
    : null;

  // Case 1: No AI result (e.g., autoClassify disabled) — rely on strong rule indicators only.
  if (!input.ai) {
    if (top && top.qualifies) {
      const closeRunnerUp = second && second.qualifies && top.score - second.score < 1.2;
      return {
        documentType: top.type,
        confidence: closeRunnerUp ? Math.min(top.normalized, 68) : top.normalized,
        reason: closeRunnerUp
          ? `Matched ${top.type} indicators (${top.matchedIndicators.join(', ')}), but ${second!.type} also scored closely. Human confirmation recommended.`
          : `Matched ${top.matchedIndicators.length} ${top.type} indicators: ${top.matchedIndicators.join(', ')}.`,
        source: 'rules',
        needsReview: Boolean(closeRunnerUp) || top.normalized < CLASSIFICATION_REVIEW_THRESHOLD,
        aiPrediction: null,
        topRuleMatch,
        indicatorsMatched: top.matchedIndicators,
        conflictDetected: Boolean(closeRunnerUp),
      };
    }
    return {
      documentType: 'Other',
      confidence: top ? top.normalized : 0,
      reason:
        input.text.trim().length < 20
          ? 'Insufficient readable text to classify reliably. Human confirmation required.'
          : 'Document did not match enough category-specific indicators. Human confirmation required.',
      source: 'rules',
      needsReview: true,
      aiPrediction: null,
      topRuleMatch,
      indicatorsMatched: top?.matchedIndicators ?? [],
      conflictDetected: false,
    };
  }

  // Case 2: AI and strong deterministic rule agree!
  if (top && top.qualifies && top.type === aiType) {
    const boosted = Math.min(99.5, Math.round(Math.max(aiConf, top.normalized, (aiConf + top.normalized) / 2 + 4) * 10) / 10);
    return {
      documentType: aiType,
      confidence: boosted,
      reason: `AI and content indicators agree (${aiType}). Matched: ${top.matchedIndicators.join(', ')}.${aiReason ? ` ${aiReason}` : ''}`,
      source: 'hybrid',
      needsReview: boosted < CLASSIFICATION_REVIEW_THRESHOLD,
      aiPrediction,
      topRuleMatch,
      indicatorsMatched: top.matchedIndicators,
      conflictDetected: false,
    };
  }

  // Case 3: AI said "Other" (or low-confidence guess) while strong deterministic indicators match a specific type.
  if (top && top.qualifies && (aiType === 'Other' || aiConf < 60)) {
    const overrideConfidence = Math.min(90, Math.round(Math.max(top.normalized, 72) * 10) / 10);
    return {
      documentType: top.type,
      confidence: overrideConfidence,
      reason: `Content indicators strongly identify ${top.type} (${top.matchedIndicators.join(', ')}), overriding uncertain AI label "${aiType}" (${aiConf.toFixed(1)}%).`,
      source: 'hybrid',
      needsReview: aiType !== 'Other' && aiConf >= 45,
      aiPrediction,
      topRuleMatch,
      indicatorsMatched: top.matchedIndicators,
      conflictDetected: true,
    };
  }

  // Case 4: Conflict between a confident AI prediction and a strong rule match for a different type.
  if (top && top.qualifies && top.type !== aiType) {
    const aiScoreEntry = scores.find((s) => s.type === aiType);
    const aiHasRuleSupport = Boolean(aiScoreEntry && aiScoreEntry.matchedIndicators.length >= 2);
    if (!aiHasRuleSupport && top.score >= 5.5 && aiConf < 90) {
      return {
        documentType: top.type,
        confidence: Math.min(78, top.normalized),
        reason: `Conflict detected: AI predicted ${aiType} (${aiConf.toFixed(1)}%) without matching indicators, whereas content matched ${top.type} (${top.matchedIndicators.join(', ')}). Please confirm.`,
        source: 'hybrid',
        needsReview: true,
        aiPrediction,
        topRuleMatch,
        indicatorsMatched: top.matchedIndicators,
        conflictDetected: true,
      };
    }
    return {
      documentType: aiType,
      confidence: Math.min(aiConf, 74),
      reason: `Conflict detected: AI predicted ${aiType} (${aiConf.toFixed(1)}%), while rule indicators also matched ${top.type} (${top.matchedIndicators.join(', ')}). Please confirm.${aiReason ? ` ${aiReason}` : ''}`,
      source: 'hybrid',
      needsReview: true,
      aiPrediction,
      topRuleMatch,
      indicatorsMatched: aiScoreEntry?.matchedIndicators ?? top.matchedIndicators,
      conflictDetected: true,
    };
  }

  // Case 5: No strong rule override — trust AI when confident, flag for human confirmation when low confidence.
  const aiRuleSupport = scores.find((s) => s.type === aiType)?.matchedIndicators ?? [];
  const lowConfidence = aiConf < CLASSIFICATION_REVIEW_THRESHOLD;
  const fallbackReason =
    aiReason ||
    (aiType === 'Other'
      ? 'No specific document category matched with sufficient confidence.'
      : `Classified as ${aiType} based on document content analysis (${aiConf.toFixed(1)}% confidence).`);

  return {
    documentType: aiType,
    confidence: aiConf,
    reason: lowConfidence
      ? `Low classification confidence (${aiConf.toFixed(1)}%). ${fallbackReason} Human confirmation requested.`
      : `${fallbackReason}${aiRuleSupport.length ? ` Matched indicators: ${aiRuleSupport.join(', ')}.` : ''}`,
    source: 'ai',
    needsReview: lowConfidence,
    aiPrediction,
    topRuleMatch,
    indicatorsMatched: aiRuleSupport,
    conflictDetected: false,
  };
}
