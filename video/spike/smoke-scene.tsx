import React from "react";
import { BigNumber, Heading, Bars, Chip, Panel, Picture, Reveal, Screen, Tag } from "../../../src/kit";

type Data = {
  module: string;
  image_file: string;
  answer: { prediction: string; confidence_percent: number; band: string; prediction_set: string[] };
  ensemble: { name: string; meta_learner: string; test_accuracy_percent: number };
  base_models_test_accuracy_percent: { name: string; value: number }[];
};

export const Scene: React.FC<{ data: Data; image: string; imageAspect: number }> = ({ data, image, imageAspect }) => {
  const rows = [
    ...data.base_models_test_accuracy_percent.map((model) => ({ label: model.name, value: model.value, text: `${model.value.toFixed(2)}%` })),
    { label: `${data.ensemble.name} + ${data.ensemble.meta_learner}`, value: data.ensemble.test_accuracy_percent, text: `${data.ensemble.test_accuracy_percent.toFixed(2)}%` },
  ];
  return (
    <Screen kicker="NeuraSight explainer" corner="03 / 08">
      <Picture src={image} aspect={imageAspect} tag={`INPUT: ${data.image_file}`} heat={{ x: 52, y: 38, r: 16, at: 1.4 }} style={{ position: "absolute", left: 0, top: 0, width: 560 }} />
      <Panel title={`MODULE: ${data.module} / calibrated output`} at={0.6} style={{ position: "absolute", left: 640, top: 0, width: 1060 }}>
        <div style={{ display: "flex", alignItems: "baseline", gap: 28 }}>
          <Heading size="display" at={0.8} style={{ lineHeight: 1 }}>{data.answer.prediction}</Heading>
          <BigNumber value={data.answer.confidence_percent} decimals={2} suffix="%" at={1} size={72} />
          <Reveal at={1.6} style={{ marginLeft: "auto" }}>
            <Chip tone="good">{data.answer.band}</Chip>
          </Reveal>
        </div>
        <Reveal at={1.8} style={{ marginTop: 18 }}>
          <Tag tone="muted">Conformal set {"{ "}{data.answer.prediction_set.join(", ")}{" }"}</Tag>
        </Reveal>
      </Panel>
      <Panel title="Test accuracy of each model" at={1.2} style={{ position: "absolute", left: 640, top: 300, width: 1060 }}>
        <Bars rows={rows} at={2} gap={0.3} />
      </Panel>
    </Screen>
  );
};
