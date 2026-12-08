import { useTranslation } from '@resgrid/i18n';
import { LABOR_RULE_MAX_REASON_LENGTH } from '@resgrid/models';
import { Box, HStack, Spinner, Text, Textarea, TextareaInput, useThemeColors, VStack } from '@resgrid/ui';
import { Ban, Info, TriangleAlert } from 'lucide-react-native';
import React from 'react';
import { View } from 'react-native';

import type { LaborRuleGate } from '../hooks/use-labor-rule-gate';
import { LaborRuleFindings } from './labor-rule-findings';

export interface LaborRuleGatePanelProps {
  gate: Pick<LaborRuleGate, 'stage' | 'findings' | 'reason' | 'setReason' | 'checking'>;
  testID: string;
}

/**
 * What labor rules say about the action in a panel or sheet: a refusal (the action cannot go ahead), a request for a reason (with the
 * field the reason goes in) or notes. Nothing while the rules have nothing to say.
 */
export const LaborRuleGatePanel: React.FC<LaborRuleGatePanelProps> = ({ gate, testID }) => {
  const { t } = useTranslation();
  const colors = useThemeColors();

  if (gate.checking) {
    return (
      <HStack space="sm" className="items-center py-1" testID={`${testID}-checking`}>
        <Spinner size="small" />
        <Text size="sm" className="text-typography-500">
          {t('laborRules.checking')}
        </Text>
      </HStack>
    );
  }

  if (gate.stage === 'clear') return null;

  if (gate.stage === 'blocked') {
    return (
      <Box className="rounded-lg bg-background-error p-3" accessibilityRole="alert" testID={`${testID}-blocked`}>
        <VStack space="sm">
          <HStack space="sm" className="items-center">
            <View>
              <Ban size={18} color={colors.error} />
            </View>
            <Text className="flex-1 font-semibold text-typography-900">{t('laborRules.blocked_title')}</Text>
          </HStack>
          <Text size="sm" className="text-typography-700">
            {t('laborRules.blocked_description')}
          </Text>
          <LaborRuleFindings findings={gate.findings} testID={`${testID}-findings`} />
        </VStack>
      </Box>
    );
  }

  if (gate.stage === 'reason') {
    return (
      <Box className="rounded-lg bg-background-warning p-3" testID={`${testID}-reason-needed`}>
        <VStack space="sm">
          <HStack space="sm" className="items-center">
            <View>
              <TriangleAlert size={18} color={colors.warning} />
            </View>
            <Text className="flex-1 font-semibold text-typography-900">{t('laborRules.reason_title')}</Text>
          </HStack>
          <Text size="sm" className="text-typography-700">
            {t('laborRules.reason_description')}
          </Text>
          <LaborRuleFindings findings={gate.findings} testID={`${testID}-findings`} />
          <Text size="sm" className="font-medium text-typography-700">
            {t('laborRules.reason_label')}
          </Text>
          <Textarea size="md">
            <TextareaInput
              value={gate.reason}
              onChangeText={gate.setReason}
              placeholder={t('laborRules.reason_placeholder')}
              maxLength={LABOR_RULE_MAX_REASON_LENGTH}
              accessibilityLabel={t('laborRules.reason_label')}
              testID={`${testID}-reason`}
            />
          </Textarea>
        </VStack>
      </Box>
    );
  }

  return (
    <Box className="rounded-lg bg-background-info p-3" testID={`${testID}-notes`}>
      <VStack space="sm">
        <HStack space="sm" className="items-center">
          <View>
            <Info size={18} color={colors.info} />
          </View>
          <Text className="flex-1 font-semibold text-typography-900">{t('laborRules.notes_title')}</Text>
        </HStack>
        <LaborRuleFindings findings={gate.findings} testID={`${testID}-findings`} />
      </VStack>
    </Box>
  );
};
