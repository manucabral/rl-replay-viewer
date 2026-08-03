export function isAbortError(error: unknown): boolean {
  return error instanceof DOMException && error.name === "AbortError";
}

export function replayAbortError(): DOMException {
  return new DOMException("Replay loading was aborted", "AbortError");
}
