const warningTags = new Set(['nudity', 'sexual content', 'explicit sexual content', 'fanservice', 'ecchi']);

export function hasFanserviceFlag(media) {
  return !!media.genres?.includes('Ecchi') || !!media.tags?.some(tag => tag &&
    (tag.isAdult || warningTags.has(tag.name?.toLowerCase())));
}

export function fanserviceLevel(media, markedLow) {
  return hasFanserviceFlag(media) ? 'flagged' : markedLow ? 'low' : 'unknown';
}
