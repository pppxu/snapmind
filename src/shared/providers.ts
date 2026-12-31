export const providers = {
  openai: { name: 'OpenAI', baseURL: 'https://api.openai.com/v1', model: 'gpt-4o-mini' },
  bailian: {
    name: '阿里云百炼',
    baseURL: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    model: 'qwen3-vl-plus',
  },
  silicon: {
    name: '硅基流动',
    baseURL: 'https://api.siliconflow.cn/v1',
    model: 'Qwen/Qwen3-VL-30B-A3B-Instruct',
  },
  ollama: { name: 'Ollama', baseURL: 'http://127.0.0.1:11434/v1', model: 'qwen3-vl:8b' },
  custom: { name: '自定义', baseURL: '', model: '' },
}
export type Provider = keyof typeof providers
export const providerIds = Object.keys(providers) as Provider[]
export const defaultPrompts = [
  '总结截图内容',
  '提取表格，输出可复制到 Excel 的制表符分隔文本',
  '解释报错并给出解决步骤',
]
export const languages = ['简体中文', '繁體中文', 'English', '日本語', '한국어']

export function commandTitle(prompt: string) {
  return (
    ['总结内容', '提取表格', '分析报错'][defaultPrompts.indexOf(prompt)] ??
    prompt.trim().split('\n')[0].slice(0, 32)
  )
}
