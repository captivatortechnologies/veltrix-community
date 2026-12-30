/** The pipeline validator transitions eligible revisions back to draft or validation failed. */
export function canValidate(status: string): boolean {
  return status === 'DRAFT' || status === 'VALIDATION_FAILED'
}
