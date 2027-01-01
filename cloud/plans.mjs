// 后台发卡与手动开通共用一份套餐。签发时保存快照，后续更改模板不影响已售卡。
export const plans = {
    trial: { label: '体验卡', days: 3, quota: 30 },
    month: { label: '月卡', days: 30, quota: 500 },
    quarter: { label: '季卡', days: 90, quota: 1800 },
    year: { label: '年卡', days: 365, quota: 800, periods: 12 },
    extra: { label: 'AI 加量包', days: 0, quota: 500 },
    permanent: { label: '永久会员', days: 0, quota: 0, permanent: true },
}

export const tasks = {
    bank: '一键生成题库',
    grade: '文字批改',
    handwriting: '手写批改',
    formula: '题图转 LaTeX',
    chat: '助手与讲解',
    recognize: '题库识别',
    generate: '出题与补全',
}
