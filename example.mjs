// Deliberately order the flexible node first to force a backtrack.
export function example({a = 12, b = 8, pin = "", feature = false} = {}) {
  return {
    machines: [
      {id: "worker-a", gib: a, labels: {gpu: "yes", fp16: "yes"}},
      {id: "worker-b", gib: b, labels: {gpu: "yes", fp16: feature ? "yes" : "no"}},
    ],
    needs: {encoder: 6, decoder: 8},
    dataflow: {
      nodes: [
        {id: "encoder", path: "dynamic", outputs: ["embedding"],
          deploy: {labels: {gpu: "yes"}, ...(pin ? {machine: pin} : {})}},
        {id: "decoder", path: "dynamic", inputs: {embedding: "encoder/embedding"},
          deploy: {labels: {gpu: "yes", fp16: "yes"}}},
      ],
    },
  };
}
