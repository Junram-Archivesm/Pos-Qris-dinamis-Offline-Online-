/**
 * Diagram alur horizontal: node muncul berurutan dan konektor di antaranya
 * mengalir halus (motion flow), mengikuti switch animasi di Pengaturan.
 */
export type FlowNode = { title: string; hint?: string };

export function FlowDiagram({
  nodes,
  ariaLabel,
  animate = true,
}: {
  nodes: FlowNode[];
  ariaLabel: string;
  animate?: boolean;
}) {
  return (
    <div
      className={`flow-diagram${animate ? ' animated' : ''}`}
      role="group"
      aria-label={ariaLabel}
    >
      {nodes.map((node, index) => (
        <div className="flow-item" key={`${node.title}-${index}`}>
          <div
            className="flow-node"
            style={{ animationDelay: `${Math.min(540, index * 90)}ms` }}
          >
            <span className="flow-index">{index + 1}</span>
            <strong>{node.title}</strong>
            {node.hint && <small>{node.hint}</small>}
          </div>
          {index < nodes.length - 1 && (
            <span className="flow-link" aria-hidden="true">
              <span
                className="flow-link-line"
                style={{ animationDelay: `${Math.min(600, index * 120)}ms` }}
              />
            </span>
          )}
        </div>
      ))}
    </div>
  );
}
