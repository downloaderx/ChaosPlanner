export async function loadAccountItems(client, userId, columns) {
  const items = [];
  const pageSize = 1000;
  let offset = 0;
  while (true) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 15000);
    let response;
    try {
      response = await client.from("items").select(columns, { count: "exact" }).eq("user_id", userId)
        .order("started_at", { ascending: false }).order("id", { ascending: false })
        .range(offset, offset + pageSize - 1).abortSignal(controller.signal);
    } finally { clearTimeout(timeout); }
    if (response.error) return { data: null, error: response.error };
    const page = response.data || [];
    items.push(...page);
    offset += page.length;
    if (!page.length || (response.count !== null && response.count !== undefined ? offset >= response.count : page.length < pageSize)) {
      return { data: [...new Map(items.map(item => [item.id,item])).values()], error: null };
    }
  }
}
