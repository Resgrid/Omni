import { FeatureFlagKeys } from '@resgrid/auth';
import { ListTodo } from 'lucide-react-native';

import type { FeatureNavEntry } from '../certifications/nav';
import { taskRoutes } from './routes';

/**
 * "Tasks" (Responder, Workforce Pro): my tasks, my audiences' unclaimed tasks, what I created and my record work. Hidden unless
 * the department has Workforce.Pro and Workforce.Tasks on (= the rights' `TasksOffered`; unknown flags are off); the screens also
 * hide themselves when the rights or Tasks/GetAccess say it is not offered. The task, new task and board screens open from it.
 */
export const tasksNav: readonly FeatureNavEntry[] = [
  {
    id: 'tasks',
    href: taskRoutes.list(),
    labelKey: 'tasks.title',
    defaultLabel: 'Tasks',
    icon: ListTodo,
    requiresFlag: [FeatureFlagKeys.WorkforcePro, FeatureFlagKeys.WorkforceTasks],
    requiresModule: 'tasks',
  },
];
