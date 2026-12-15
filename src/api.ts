export class ApiError extends Error {
  constructor(public status: number, message: string) { super(message) }
}

export async function api<T>(path: string, method = 'GET', input?: unknown): Promise<T> {
  const response = await fetch('/api' + path, {
    method,
    headers: { 'Content-Type': 'application/json', 'X-Daylist': '1' },
    body: input === undefined ? undefined : JSON.stringify(input)
  })
  const data = await response.json()
  if (!response.ok) throw new ApiError(response.status, data.error)
  return data
}
