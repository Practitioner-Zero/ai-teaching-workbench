// Synthetic teacher rules and manually labelled queries; never uses account data.
export const teacherRules = [
  { id: 'leave', title: '学生请假', content: '提前请假需要审批，批准后不计课时。' },
  { id: 'makeup', title: '补课安排', content: '补课需要重新选择时间，避免与原课程冲突。' },
  { id: 'group', title: '班课人数', content: '班课课酬按实际到课人数对应的费率计算。' },
  { id: 'salary', title: '义务课时', content: '每个自然月累计义务课时，超额部分为绩效课时。' },
  { id: 'trial', title: '试听课程', content: '试听需要教师确认实际时长，按机构已确认的试听规则核算。' },
  { id: 'cancel', title: '机构取消', content: '机构取消的课程不计课时，保留取消原因。' },
  { id: 'duration', title: '授课时长', content: '按实际授课分钟数折算小时，不足一小时按分钟折算。' },
  { id: 'base', title: '未满义务课时的底薪', content: '未满义务课时时底薪待机构确认，不自动按比例扣减。' },
];

export const teacherQueries = [
  { query: '学生请假怎么处理', relevant: ['leave'] },
  { query: '补课时间冲突怎么办', relevant: ['makeup'] },
  { query: '班课人数费率怎么算', relevant: ['group'] },
  { query: '自然月义务课时超额怎么算', relevant: ['salary'] },
  { query: '请假以后补课要怎么安排', relevant: ['leave', 'makeup'] },
  { query: '娃今天来不了，老板点头以后，这节还记不记工作量', relevant: ['leave'] },
  { query: '小班原本六个娃，只来了三个，我这堂能挣多少', relevant: ['group'] },
  { query: '老板临时通知今天不用上了，这堂还算吗', relevant: ['cancel'] },
  { query: '只教了四十五分钟，该记多少工作量', relevant: ['duration'] },
  { query: '这个月还没达到约定的最低教学量，固定工资就直接扣吗', relevant: ['base'] },
  { query: '宇宙飞船燃料怎么选', relevant: [] },
];
