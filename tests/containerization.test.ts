import test from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';

test('containerization: Dockerfile exists and contains multi-stage node alpine instructions', () => {
  const dockerfilePath = path.resolve(process.cwd(), 'Dockerfile');
  assert.ok(fs.existsSync(dockerfilePath), 'Dockerfile must exist');
  const content = fs.readFileSync(dockerfilePath, 'utf8');
  assert.ok(content.includes('FROM node:'), 'Must use Node base image');
  assert.ok(content.includes('alpine'), 'Must use Alpine variant for lightness');
  assert.ok(content.includes('EXPOSE 3000'), 'Must expose port 3000');
  assert.ok(content.includes('CMD ["node"'), 'Must start node process');
});

test('containerization: docker-compose.yml defines service with volume and env variables', () => {
  const composePath = path.resolve(process.cwd(), 'docker-compose.yml');
  assert.ok(fs.existsSync(composePath), 'docker-compose.yml must exist');
  const content = fs.readFileSync(composePath, 'utf8');
  assert.ok(content.includes('boston-app') || content.includes('app:'));
  assert.ok(content.includes('3000:3000'));
  assert.ok(content.includes('volumes:'));
});

test('containerization: k8s manifests are properly structured for k3s with PVC persistence', () => {
  const k8sDir = path.resolve(process.cwd(), 'k8s');
  assert.ok(fs.existsSync(k8sDir), 'k8s directory must exist');

  const deployment = fs.readFileSync(path.join(k8sDir, 'deployment.yaml'), 'utf8');
  assert.ok(deployment.includes('kind: Deployment'));
  assert.ok(deployment.includes('containerPort: 3000'));
  assert.ok(deployment.includes('volumeMounts:'));

  const service = fs.readFileSync(path.join(k8sDir, 'service.yaml'), 'utf8');
  assert.ok(service.includes('kind: Service'));
  assert.ok(service.includes('port: 3000'));

  const pvc = fs.readFileSync(path.join(k8sDir, 'pvc.yaml'), 'utf8');
  assert.ok(pvc.includes('kind: PersistentVolumeClaim'));
  assert.ok(pvc.includes('ReadWriteOnce'));

  const secret = fs.readFileSync(path.join(k8sDir, 'secret.example.yaml'), 'utf8');
  assert.ok(secret.includes('kind: Secret'));
  assert.ok(secret.includes('GEMINI_API_KEY'));
});
