
function calculateStoreConfidence({
  source,
  storeCount,
  previousCount,
  previousScrapedAt,
  locatorPageExists,
  hasStructuredData,
  storesHaveCoords,
  storesHaveAddresses,
  manuallyVerifiedAt,
}) {
  let score = 0;
  const flags = [];

  const sourceScores = {
    'widget_api': 40,
    'xhr_intercept': 35,
    'api_detection': 30,
    'manual': 35,
    'override': 35,
    'dom_parsing': 20,
    'json_array': 20,
    'text_extraction': 15,
    'store_elements': 15,
    'rendered_items': 15,
    'wikipedia': 10,
    'common_pages': 15,
    'browser_scrape': 20,
    'none': 0,
  };
  score += sourceScores[source] || 0;

  if (storesHaveCoords) score += 5;

  if (previousCount !== null && previousCount !== undefined && previousScrapedAt) {
    const daysSinceLast = (Date.now() - new Date(previousScrapedAt).getTime())
      / (1000 * 60 * 60 * 24);
    const changePercent = Math.abs(storeCount - previousCount)
      / Math.max(previousCount, 1) * 100;

    if (changePercent < 10) {
      score += 15;
    } else if (changePercent < 30) {
      score += 10;
    } else if (changePercent > 50 && daysSinceLast < 30) {
      score += 0;
      flags.push('suspicious_rapid_change');
    } else {
      score += 5;
    }
  }

  if (storesHaveAddresses) score += 5;
  if (hasStructuredData) score += 3;
  if (locatorPageExists) score += 2;

  if (manuallyVerifiedAt) {
    const daysSinceVerification = (Date.now() - new Date(manuallyVerifiedAt).getTime())
      / (1000 * 60 * 60 * 24);

    if (daysSinceVerification < 30) score += 10;
    else if (daysSinceVerification < 90) score += 7;
    else if (daysSinceVerification < 180) score += 3;
  }

  if (storeCount === 0 && locatorPageExists) {
    score -= 15;
    flags.push('locator_exists_but_no_stores_found');
  }

  const finalScore = Math.max(0, Math.min(100, score));

  let tier;
  if (finalScore >= 70) tier = 'high';
  else if (finalScore >= 40) tier = 'medium';
  else tier = 'low';

  return {
    score: finalScore,
    tier,
    source: source || 'none',
    flags,
  };
}

module.exports = { calculateStoreConfidence };
