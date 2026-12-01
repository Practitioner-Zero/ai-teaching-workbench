import 'dotenv/config';
import { checkRetrieval } from './retrieval-check.js';

const args = process.argv.slice(2);
if (args.includes('--help')) {
  console.log('npm run check:retrieval -- [--live]\n默认仅核验配置；--live 使用合成规则检查本机向量化、BM25、重排服务。\n不启动服务、不连接业务库、不访问向量库，不评估完整检索质量。');
} else if (args.some(arg => arg !== '--live')) {
  console.error('参数不支持，请使用 --help 查看用法。');
  process.exitCode = 2;
} else {
  const controller = new AbortController();
  const cancel = () => controller.abort();
  process.once('SIGINT', cancel);
  process.once('SIGTERM', cancel);
  try {
    const result = await checkRetrieval(process.env, { live: args.includes('--live'), signal: controller.signal });
    console.log(JSON.stringify(result, null, 2));
    process.exitCode = controller.signal.aborted ? 130 : result.status === 'checks_passed' ? 0 : 1;
  } catch {
    console.error('检查未能完成，请核对本机运行环境。');
    process.exitCode = 1;
  } finally {
    process.removeListener('SIGINT', cancel);
    process.removeListener('SIGTERM', cancel);
  }
}
