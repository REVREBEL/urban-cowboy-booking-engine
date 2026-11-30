/** Remove server-owned fields before sending a listed setting back to the API. */
export function writableAppSetting<T extends { id?: unknown; updatedAt?: unknown }>(setting: T) {
  const { id, updatedAt, ...input } = setting;
  void id;
  void updatedAt;
  return input;
}
