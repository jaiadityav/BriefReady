/**
 * Deterministic Evidence & Integrity Auditor.
 * Verifies every AI-returned quote against the exact original client request,
 * removes duplicate requirements, cleans dangling requirement ID references,
 * and enforces the rule that CONFIRMED requirements must have verifiable evidence.
 */

function normalizeWhitespace(text) {
  return String(text || '')
    .toLowerCase()
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/\s+/g, ' ')
    .trim();
}

export function verifyQuoteAgainstSource(originalRequest, evidenceQuote) {
  const source = typeof originalRequest === 'string' ? originalRequest : '';
  const quote = typeof evidenceQuote === 'string' ? evidenceQuote.trim() : '';

  if (!quote) {
    return {
      matched: false,
      matchType: 'NONE',
    };
  }

  if (source.toLowerCase().includes(quote.toLowerCase())) {
    return {
      matched: true,
      matchType: 'EXACT_SUBSTRING',
    };
  }

  const normSource = normalizeWhitespace(source);
  const normQuote = normalizeWhitespace(quote);
  if (normQuote.length >= 3 && normSource.includes(normQuote)) {
    return {
      matched: true,
      matchType: 'NORMALIZED_WHITESPACE',
    };
  }

  return {
    matched: false,
    matchType: 'UNMATCHED',
  };
}

function titleFingerprint(title) {
  return String(title || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Audit and harden a normalized BriefReady response against originalRequest.
 * Never invents client quotes or silently accepts fabricated CONFIRMED claims.
 */
export function auditAnalysisIntegrity(analysis) {
  const warnings = Array.isArray(analysis._validationWarnings)
    ? [...analysis._validationWarnings]
    : [];
  const originalRequest = analysis.originalRequest || '';

  // 1. Deduplicate requirements by normalized title fingerprint & remap IDs
  const seenTitles = new Map();
  const idRemap = new Map();
  const uniqueRequirements = [];

  for (const req of analysis.requirements || []) {
    const fp = titleFingerprint(req.title);
    if (fp && seenTitles.has(fp)) {
      const canonicalId = seenTitles.get(fp);
      idRemap.set(req.id, canonicalId);
      warnings.push(`Removed duplicate requirement ${req.id} ("${req.title}") — merged with ${canonicalId}.`);
      continue;
    }
    if (fp) {
      seenTitles.set(fp, req.id);
    }
    idRemap.set(req.id, req.id);
    uniqueRequirements.push({ ...req });
  }

  const validReqIds = new Set(uniqueRequirements.map((r) => r.id));

  // 2. Verify quotes and apply CONFIRMED anti-hallucination guardrails
  let verifiedQuotes = 0;
  let unverifiedQuotes = 0;
  let missingEvidenceItems = 0;

  const auditedRequirements = uniqueRequirements.map((req) => {
    const updated = { ...req };
    const quoteCheck = verifyQuoteAgainstSource(originalRequest, updated.evidence);

    if (updated.status === 'MISSING') {
      missingEvidenceItems += 1;
      if (updated.evidence && updated.evidence.trim()) {
        // MISSING requirements must not carry fabricated evidence
        if (!quoteCheck.matched) {
          warnings.push(`Cleared unverified quote attached to MISSING requirement ${updated.id}.`);
          updated.evidence = '';
        }
      }
      updated.verification = {
        status: 'NOT_APPLICABLE',
        matchType: 'NONE',
        note: 'Missing requirement has no client quote by definition.',
      };
    } else if (!updated.evidence || !updated.evidence.trim()) {
      missingEvidenceItems += 1;
      if (updated.status === 'CONFIRMED') {
        // Never allow a CONFIRMED requirement with zero supporting evidence
        updated.status = 'UNCLEAR';
        updated.confidence = 'LOW';
        updated.reason = `${updated.reason ? `${updated.reason} ` : ''}[Downgraded from CONFIRMED to UNCLEAR because no verbatim client evidence was provided.]`;
        warnings.push(`Downgraded ${updated.id} from CONFIRMED to UNCLEAR (no supporting quote).`);
      }
      updated.verification = {
        status: 'UNVERIFIED',
        matchType: 'NONE',
        note: 'No supporting evidence quote was supplied.',
      };
    } else if (quoteCheck.matched) {
      verifiedQuotes += 1;
      updated.verification = {
        status: 'VERIFIED',
        matchType: quoteCheck.matchType,
        note:
          quoteCheck.matchType === 'EXACT_SUBSTRING'
            ? 'Exact verbatim quote verified against originalRequest.'
            : 'Quote matched originalRequest after whitespace/quote normalization.',
      };
    } else {
      unverifiedQuotes += 1;
      updated.confidence = 'LOW';
      if (updated.status === 'CONFIRMED') {
        updated.status = 'UNCLEAR';
        updated.reason = `${updated.reason ? `${updated.reason} ` : ''}[Downgraded from CONFIRMED to UNCLEAR because quote could not be verified verbatim in the original request.]`;
        warnings.push(
          `Downgraded ${updated.id} from CONFIRMED to UNCLEAR (evidence quote did not match original request).`
        );
      } else {
        warnings.push(`Unverified evidence quote flagged on ${updated.id}.`);
      }
      updated.verification = {
        status: 'UNVERIFIED',
        matchType: 'UNMATCHED',
        note: 'Quote could not be matched verbatim against the original client request.',
      };
    }

    // Remap and filter requirement-level dependency references
    const cleanRefList = (list) => {
      if (!Array.isArray(list)) return undefined;
      const mapped = [];
      for (const rawId of list) {
        const target = idRemap.get(rawId) || rawId;
        if (target !== updated.id && validReqIds.has(target) && !mapped.includes(target)) {
          mapped.push(target);
        }
      }
      return mapped;
    };

    if (Array.isArray(updated.dependencies)) {
      updated.dependencies = cleanRefList(updated.dependencies);
    }
    if (Array.isArray(updated.blockedBy)) {
      updated.blockedBy = cleanRefList(updated.blockedBy);
    }
    if (Array.isArray(updated.blocks)) {
      updated.blocks = cleanRefList(updated.blocks);
    }

    return updated;
  });

  // 3. Clean dangling references & deduplicate suggestedRequirements / clientQuestions / contradictions
  const cleanIds = (list) =>
    Array.isArray(list)
      ? [...new Set(list.map((id) => idRemap.get(id) || id).filter((id) => validReqIds.has(id)))]
      : [];

  // Deduplicate suggestedRequirements against extracted requirements AND themselves
  const seenSuggestionTitles = new Set();
  const auditedSuggestions = [];
  for (const sug of analysis.suggestedRequirements || []) {
    const fp = titleFingerprint(sug.title);
    if (!fp) continue;
    if (seenTitles.has(fp)) {
      warnings.push(`Removed suggestion ${sug.id} ("${sug.title}") — already exists in extracted requirements.`);
      continue;
    }
    if (seenSuggestionTitles.has(fp)) {
      warnings.push(`Removed duplicate suggestion ${sug.id} ("${sug.title}").`);
      continue;
    }
    seenSuggestionTitles.add(fp);
    auditedSuggestions.push({
      ...sug,
      source: 'AI_SUGGESTION',
      relatedRequirementIds: cleanIds(sug.relatedRequirementIds),
    });
  }

  // Deduplicate clientQuestions by normalized question text
  const seenQuestions = new Set();
  const auditedQuestions = [];
  for (const q of analysis.clientQuestions || []) {
    const qfp = titleFingerprint(q.question);
    if (qfp && seenQuestions.has(qfp)) {
      warnings.push(`Removed duplicate client question ${q.id}.`);
      continue;
    }
    if (qfp) seenQuestions.add(qfp);
    auditedQuestions.push({
      ...q,
      relatedRequirementIds: cleanIds(q.relatedRequirementIds),
    });
  }

  // Verify contradiction statements verbatim; drop fabricated contradictions with 0 matched quotes
  const auditedContradictions = [];
  for (const c of analysis.contradictions || []) {
    const rawStatements = Array.isArray(c.conflictingStatements) ? c.conflictingStatements : [];
    const verifiedStatements = rawStatements.map((s) => ({
      text: s,
      verified: verifyQuoteAgainstSource(originalRequest, s).matched,
    }));
    const verifiedCount = verifiedStatements.filter((v) => v.verified).length;

    if (rawStatements.length > 0 && verifiedCount === 0) {
      warnings.push(
        `Dropped unverified contradiction ${c.id} ("${c.title}") because none of its conflicting statements matched the original request.`
      );
      continue;
    }

    let verificationStatus = 'UNVERIFIED';
    if (verifiedCount >= 2 && verifiedCount === verifiedStatements.length) {
      verificationStatus = 'VERIFIED';
    } else if (verifiedCount >= 1) {
      verificationStatus = 'PARTIAL';
      warnings.push(`Contradiction ${c.id} has partial verbatim quote match (${verifiedCount}/${verifiedStatements.length}).`);
    }

    auditedContradictions.push({
      ...c,
      relatedRequirementIds: cleanIds(c.relatedRequirementIds),
      conflictingStatements: rawStatements,
      verificationStatus,
      verifiedStatements,
    });
  }

  const auditedRisks = (analysis.developerRisks || []).map((rk) => ({
    ...rk,
    relatedRequirementIds: cleanIds(rk.relatedRequirementIds),
  }));

  const auditedDependencies = (analysis.dependencies || [])
    .map((d) => ({
      ...d,
      fromRequirementId: idRemap.get(d.fromRequirementId) || d.fromRequirementId,
      toRequirementId: idRemap.get(d.toRequirementId) || d.toRequirementId,
    }))
    .filter(
      (d) =>
        d.fromRequirementId !== d.toRequirementId &&
        validReqIds.has(d.fromRequirementId) &&
        validReqIds.has(d.toRequirementId)
    );

  // Deduplicate global dependency edges
  const seenEdges = new Set();
  const dedupedDeps = [];
  for (const dep of auditedDependencies) {
    const edgeKey = `${dep.fromRequirementId}|${dep.relationType}|${dep.toRequirementId}`;
    if (!seenEdges.has(edgeKey)) {
      seenEdges.add(edgeKey);
      dedupedDeps.push(dep);
    }
  }

  const { _validationWarnings, ...cleanAnalysis } = analysis;

  return {
    analysis: {
      ...cleanAnalysis,
      requirements: auditedRequirements,
      suggestedRequirements: auditedSuggestions,
      clientQuestions: auditedQuestions,
      contradictions: auditedContradictions,
      developerRisks: auditedRisks,
      dependencies: dedupedDeps,
    },
    evidenceAudit: {
      totalRequirements: auditedRequirements.length,
      verifiedQuotes,
      unverifiedQuotes,
      missingEvidenceItems,
      suggestedCount: auditedSuggestions.length,
      verifiedContradictions: auditedContradictions.filter((c) => c.verificationStatus === 'VERIFIED').length,
    },
    warnings,
  };
}
