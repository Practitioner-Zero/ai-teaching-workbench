import { evaluateLocalRetrieval, TestCollectionCleanupError } from './local-retrieval.eval.js';
import { checkRetrievalQuality } from './retrieval-quality.js';

const args = process.argv.slice(2);
if (args.length !== 1 || !['--components', '--milvus'].includes(args[0])) {
  console.log('用法：npm run eval:local -- --components | --milvus\n仅使用固定合成规则和本机服务。--components 不连接向量库；--milvus 创建专用测试集合并在结束时删除。');
  if (!args.includes('--help')) process.exitCode = 2;
} else {
  const controller = new AbortController();
  const cancel = () => controller.abort();
  process.once('SIGINT', cancel);
  process.once('SIGTERM', cancel);
  try {
    const result = await evaluateLocalRetrieval(args[0] === '--milvus', controller.signal);
    const quality = checkRetrievalQuality(result.rows);
    console.log(JSON.stringify({ ...result, quality }, null, 2));
    if (!quality.passed) process.exitCode = 1;
  } catch (error) {
    if (error instanceof TestCollectionCleanupError) {
      console.error(`评测未完成，测试集合清理未确认：${error.collection}。请检查 Milvus 后仅清理此集合。`);
    } else console.error('评测未完成，请核对本机服务；如已创建测试集合，请核对清理提示。');
    process.exitCode = controller.signal.aborted ? 130 : 1;
  } finally {
    process.removeListener('SIGINT', cancel);
    process.removeListener('SIGTERM', cancel);
  }
}
