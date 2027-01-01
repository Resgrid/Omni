import { useTranslation } from '@resgrid/i18n';
import type { ChecklistRun } from '@resgrid/models';
import { Pressable, Text, useThemeColors } from '@resgrid/ui';
import { Check, CircleCheck, Clock, type LucideIcon, Minus, TriangleAlert, X } from 'lucide-react-native';
import React from 'react';
import { StyleSheet, View } from 'react-native';

import { type ChecklistItemProgress, type ChecklistItemState, ChecklistRunState } from '../lib/checklist-form';

interface ProgressLook {
  labelKey: string;
  /** No icon: the step shows its number. */
  icon: LucideIcon | null;
  token: 'success-700' | 'error-700' | 'warning-800' | 'typography-600';
  text: string;
  step: string;
}

const LOOKS: Record<ChecklistItemProgress, ProgressLook> = {
  open: { labelKey: 'checklists.labels.Unanswered', icon: null, token: 'typography-600', text: 'text-typography-600', step: 'border-outline-300 bg-background-0' },
  attention: { labelKey: 'checklists.ui.needsAttention', icon: TriangleAlert, token: 'warning-800', text: 'text-warning-800', step: 'border-warning-300 bg-warning-50' },
  passed: { labelKey: 'checklists.labels.Passed', icon: Check, token: 'success-700', text: 'text-success-700', step: 'border-success-300 bg-success-50' },
  failed: { labelKey: 'checklists.labels.Failed', icon: X, token: 'error-700', text: 'text-error-700', step: 'border-error-300 bg-error-50' },
  answered: { labelKey: 'checklists.labels.Answered', icon: Check, token: 'success-700', text: 'text-success-700', step: 'border-success-300 bg-success-50' },
  notApplicable: { labelKey: 'checklists.ui.notApplicable', icon: Minus, token: 'typography-600', text: 'text-typography-600', step: 'border-outline-300 bg-background-100' },
};

/** Where the item on screen stands, in words and colour. */
export const ChecklistItemStatus: React.FC<{ progress: ChecklistItemProgress }> = ({ progress }) => {
  const { t } = useTranslation();
  const colors = useThemeColors();
  const { icon: Icon, labelKey, token, text } = LOOKS[progress];

  return (
    <View style={styles.row} testID="checklist-item-status">
      {Icon ? (
        <View style={styles.icon}>
          <Icon size={16} color={colors.token(token)} />
        </View>
      ) : null}
      <Text size="sm" className={`font-bold ${text}`}>
        {t(labelKey)}
      </Text>
    </View>
  );
};

export interface ChecklistProgressStepsProps {
  states: readonly ChecklistItemState[];
  done: number;
  index: number;
  onSelect: (index: number) => void;
}

/** How much of the run is done, and one button per item (its number until answered, then how it stands) to go to it. */
export const ChecklistProgressSteps: React.FC<ChecklistProgressStepsProps> = ({ states, done, index, onSelect }) => {
  const { t } = useTranslation();
  const colors = useThemeColors();

  if (states.length === 0) return null;

  return (
    <View className="mt-3">
      <Text className="font-bold text-typography-800" accessibilityLiveRegion="polite" testID="checklist-run-progress">
        {t('checklists.ui.progress', { done, total: states.length })}
      </Text>
      <View style={styles.steps}>
        {states.map(({ item, progress }, position) => {
          const { icon: Icon, labelKey, token, step } = LOOKS[progress];
          const isCurrent = position === index;

          return (
            <Pressable
              key={item.Id}
              onPress={() => onSelect(position)}
              accessibilityRole="button"
              accessibilityState={{ selected: isCurrent }}
              accessibilityLabel={`${position + 1}. ${item.Name}, ${t(labelKey)}`}
              style={styles.step}
              className={`${step} ${isCurrent ? 'border-2 border-primary-600' : 'border'}`}
              testID={`checklist-step-${item.Id}`}
            >
              {Icon ? (
                <View>
                  <Icon size={18} color={colors.token(token)} />
                </View>
              ) : (
                <Text size="sm" className="text-typography-700">
                  {String(position + 1)}
                </Text>
              )}
            </Pressable>
          );
        })}
      </View>
    </View>
  );
};

/** What the last save did, beside the buttons that were pressed. */
export const ChecklistRunNotice: React.FC<{ text: string; isWaiting: boolean }> = ({ text, isWaiting }) => {
  const colors = useThemeColors();
  const Icon = isWaiting ? Clock : CircleCheck;

  return (
    <View style={styles.banner} className={isWaiting ? 'border-warning-300 bg-warning-50' : 'border-success-300 bg-success-50'}>
      <View style={styles.icon}>
        <Icon size={20} color={colors.token(isWaiting ? 'warning-800' : 'success-700')} />
      </View>
      <Text className={isWaiting ? 'flex-1 text-warning-800' : 'flex-1 text-success-700'} accessibilityLiveRegion="polite" testID="checklist-run-notice">
        {text}
      </Text>
    </View>
  );
};

/** A submitted run, at the top of its sheet: completed or awaiting its witness, with the server's score and result. */
export const ChecklistRunOutcome: React.FC<{ run: ChecklistRun }> = ({ run }) => {
  const { t } = useTranslation();
  const colors = useThemeColors();
  const isAwaiting = run.State === ChecklistRunState.AwaitingWitness;
  const isWarning = isAwaiting || run.Passed === false;
  const Icon = isAwaiting ? Clock : run.Passed === false ? TriangleAlert : CircleCheck;
  const text = isWarning ? 'text-warning-800' : 'text-success-700';
  const result = run.Passed == null ? null : t(run.Passed ? 'checklists.labels.Passed' : 'checklists.labels.Failed');

  return (
    <View style={styles.banner} className={isWarning ? 'border-warning-300 bg-warning-50' : 'border-success-300 bg-success-50'} accessibilityLiveRegion="polite">
      <View style={styles.icon}>
        <Icon size={22} color={colors.token(isWarning ? 'warning-800' : 'success-700')} />
      </View>
      <View style={styles.body}>
        {isAwaiting ? null : <Text className={`font-bold ${text}`}>{t('checklists.labels.ChecklistCompleted')}</Text>}
        <Text className={text} testID="checklist-run-state">
          {[t(isAwaiting ? 'checklists.labels.AwaitingWitness' : 'checklists.labels.Submitted'), `${t('checklists.labels.Score')}: ${run.Score ?? '—'}`, result].filter((part) => part !== null).join(' · ')}
        </Text>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center' },
  icon: { marginEnd: 8 },
  steps: { flexDirection: 'row', flexWrap: 'wrap', marginTop: 8 },
  step: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', marginEnd: 8, marginBottom: 8 },
  banner: { flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderRadius: 8, padding: 12, marginTop: 12 },
  body: { flex: 1 },
});
