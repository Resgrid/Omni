import { useTranslation } from '@resgrid/i18n';
import type { LaborRuleFindingData } from '@resgrid/models';
import { Badge, BadgeText, HStack, Text, VStack } from '@resgrid/ui';
import React, { useMemo } from 'react';

import { laborRuleKindKey, laborRuleSeverityLabel, orderFindings } from '../lib/labor-rule-gate';

export interface LaborRuleFindingsProps {
  findings: readonly LaborRuleFindingData[];
  testID: string;
}

const findingKey = (finding: LaborRuleFindingData): string => `${finding.LaborRuleSetId}-${finding.LaborRuleId}-${finding.UserId ?? ''}-${finding.WindowStartUtc ?? ''}`;

/** Labor rule findings, most severe first: the severity, the rule's kind and the server's explanation (measured against the limit). */
export const LaborRuleFindings: React.FC<LaborRuleFindingsProps> = ({ findings, testID }) => {
  const { t } = useTranslation();
  const ordered = useMemo(() => orderFindings(findings), [findings]);

  return (
    <VStack space="xs" testID={testID}>
      {ordered.map((finding) => {
        const severity = laborRuleSeverityLabel(finding.Severity);

        return (
          <VStack key={findingKey(finding)} space="xs" className="rounded-md border border-outline-100 bg-background-0 p-2" testID={`${testID}-${finding.LaborRuleId}`}>
            <HStack space="sm" className="items-center">
              <Badge action={severity.action} size="sm">
                <BadgeText>{t(severity.key)}</BadgeText>
              </Badge>
              <Text size="sm" className="flex-1 font-medium text-typography-900">
                {t(laborRuleKindKey(finding.Kind))}
              </Text>
            </HStack>
            {finding.Message ? (
              <Text size="sm" className="text-typography-700">
                {finding.Message}
              </Text>
            ) : null}
          </VStack>
        );
      })}
    </VStack>
  );
};
