const messages = {
  ANNOTATION_CONFLICT: "The annotation changed or was deleted. Reload before editing again.",
  ANNOTATION_SAVE_UNCONFIRMED: "The save could not be confirmed. Reload the annotation before retrying.",
  ANNOTATION_UNAVAILABLE: "Annotations are temporarily unavailable. Try again later.",
  ANNOTATION_ACCESS: "Check your sign-in and access to this annotation.",
  ANNOTATION_RATE_LIMITED: "Too many annotation requests. Try again later.",
  ANNOTATION_INVALID: "The annotation request or response was invalid.",
  ANNOTATION_PREVIEW: "Only a temporary preview is available for this annotation.",
} as const;

export type AnnotationErrorCode = keyof typeof messages;
export type AnnotationRequestOptions = {
  /** Opt into actionable errors. Existing clients still receive null on failure. */
  throwOnError?: boolean;
};

export class AnnotationRequestError extends Error {
  constructor(readonly code: AnnotationErrorCode, readonly status?: number) {
    super(messages[code]);
    this.name = "AnnotationRequestError";
  }
}

type ResponseLike = { status: number; ok: boolean; json(): Promise<unknown> };

/** For direct annotation routes as well as Lingop clients. Never expose a
 * provider error, request payload or private key as a user-facing message. */
export async function annotationErrorFromResponse(response: ResponseLike): Promise<AnnotationRequestError> {
  const { status } = response;
  if (status === 409) return new AnnotationRequestError("ANNOTATION_CONFLICT", status);
  if (status === 401 || status === 403) return new AnnotationRequestError("ANNOTATION_ACCESS", status);
  if (status === 429) return new AnnotationRequestError("ANNOTATION_RATE_LIMITED", status);
  if (status >= 400 && status < 500 && status !== 408) {
    return new AnnotationRequestError("ANNOTATION_INVALID", status);
  }
  let code: unknown;
  try {
    code = ((await response.json()) as { code?: unknown } | null)?.code;
  } catch { /* Older deployments and proxies can return plain text. */ }
  // A bare 5xx may come from a proxy after a commit. Only the processor
  // knows whether it is safe to repeat the operation.
  if (code === "ANNOTATION_UNAVAILABLE" || code === "ANNOTATION_INVALID") {
    return new AnnotationRequestError(code, status);
  }
  return new AnnotationRequestError("ANNOTATION_SAVE_UNCONFIRMED", status);
}

export async function requestAnnotationJson(send: () => Promise<ResponseLike>): Promise<unknown> {
  try {
    const response = await send();
    if (!response.ok) throw await annotationErrorFromResponse(response);
    return await response.json();
  } catch (error) {
    if (error instanceof AnnotationRequestError) throw error;
    throw new AnnotationRequestError("ANNOTATION_SAVE_UNCONFIRMED");
  }
}

export function annotationFailure(error: unknown, options?: AnnotationRequestOptions): null {
  const failure = error instanceof AnnotationRequestError
    ? error : new AnnotationRequestError("ANNOTATION_UNAVAILABLE");
  if (options?.throwOnError) throw failure;
  console.error(failure.message);
  return null;
}
