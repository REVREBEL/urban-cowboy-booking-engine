// Replace placeholders; for @xyflow/react v12-style generics.
import type { Node } from '@xyflow/react';

export interface {{NodeData}} extends Record<string, unknown> {
  title: string;
  description?: string;
}
export type {{NodeName}} = Node<{{NodeData}}, '{{nodeType}}'>;
