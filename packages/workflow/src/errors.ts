/** A problem to show the coordinator as it is, without a stack trace. */
export class WorkflowError extends Error {
  override name = 'WorkflowError';
}

export function fail(message: string): never {
  throw new WorkflowError(message);
}
