// Replace placeholders; rename types.template.ts to types.ts.
import { memo } from 'react';
import { Handle, Position, NodeResizer, type NodeProps } from '@xyflow/react';
import type { {{NodeName}} as NodeType } from './types';

export const {{NodeName}} = memo(function {{NodeName}}({ data, selected }: NodeProps<NodeType>) {
  return (
    <>
      <NodeResizer isVisible={selected} />
      <div className="node-container">
        <Handle type="target" position={Position.Top} />
        {data.title}
        <Handle type="source" position={Position.Bottom} />
      </div>
    </>
  );
});
