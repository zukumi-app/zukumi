import { expect, it } from 'vitest';
import { Metrics } from './metrics.ts';

it('with observed times should count them in every bucket they fit into', () => {
  const metrics = new Metrics();
  metrics.saving.observe(2);
  metrics.saving.observe(120);

  const lines = metrics.render().split('\n');

  expect(lines).toContain('# TYPE zukumi_saving_seconds histogram');
  expect(lines).toContain('zukumi_saving_seconds_bucket{le="0.001"} 0');
  expect(lines).toContain('zukumi_saving_seconds_bucket{le="0.0025"} 1');
  expect(lines).toContain('zukumi_saving_seconds_bucket{le="0.15"} 2');
  expect(lines).toContain('zukumi_saving_seconds_bucket{le="+Inf"} 2');
  expect(lines).toContain('zukumi_saving_seconds_count 2');
});

it('with several reasons should count each on its own', () => {
  const metrics = new Metrics();
  metrics.rejections.add({ reason: 'forbidden' });
  metrics.rejections.add({ reason: 'invalid' });
  metrics.rejections.add({ reason: 'invalid' });

  const text = metrics.render();

  expect(text).toContain('zukumi_rejections_total{reason="forbidden"} 1');
  expect(text).toContain('zukumi_rejections_total{reason="invalid"} 2');
});

it('with a gauge should read its value when asked', () => {
  const metrics = new Metrics();
  let connections = 1;
  metrics.addGauge('zukumi_connections', 'Open connections.', () => connections);
  connections = 3;

  expect(metrics.render()).toContain('\nzukumi_connections 3\n');
});
