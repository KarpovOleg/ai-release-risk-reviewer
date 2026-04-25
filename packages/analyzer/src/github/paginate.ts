type PageFetcher<T> = (page: number, perPage: number) => Promise<T[]>;

export async function fetchAllPages<T>(
  fetchPage: PageFetcher<T>,
  options?: {
    limit?: number;
    perPage?: number;
  },
) {
  const perPage = options?.perPage ?? 100;
  const limit = options?.limit;
  const results: T[] = [];
  let page = 1;

  while (limit === undefined || results.length < limit) {
    const items = await fetchPage(page, perPage);

    if (items.length === 0) {
      break;
    }

    results.push(...items);

    if (items.length < perPage) {
      break;
    }

    page += 1;
  }

  return limit === undefined ? results : results.slice(0, limit);
}
