// Small helpers for route handlers.

/** 401 that the browser code recognises (x-jinchin-signin) and answers by going to the login page. */
export const signedOut = () =>
  Response.json({ detail: "Нэвтэрч орно уу." }, { status: 401, headers: { "x-jinchin-signin": "1" } });

export const refused = (detail = "Энэ үйлдлийг хийх эрхгүй байна.") => Response.json({ detail }, { status: 403 });

export const invalid = (detail: string) => Response.json({ detail }, { status: 422 });

/** JSON body up to `max` bytes, or null. */
export async function jsonBody(req: Request, max = 2_000_000): Promise<unknown> {
  const text = await req.text();
  if (text.length > max) return null;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}
