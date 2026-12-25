import { securityStore } from '@resgrid/auth';
import { parseApiUtcDate } from '@resgrid/core/utils/dates';
import { generateDataId, personnelFullName, usePersonnelStore, useTasksStore, useUnitsStore } from '@resgrid/data';
import { useUnsavedChanges } from '@resgrid/features/auth-ui/hooks/use-unsaved-changes';
import { goBackOr } from '@resgrid/features/auth-ui/lib/navigation';
import { useDepartmentTimeZone } from '@resgrid/features/department-config';
import { useTranslation } from '@resgrid/i18n';
import { DEPARTMENT_TASK_ANY_CREW, DepartmentTaskAudienceKind } from '@resgrid/models';
import { Button, ButtonSpinner, ButtonText, DateTimeField, Input, InputField, KeyboardAwareScrollView, ScreenHeader, SearchInput, showToast, Text, Textarea, TextareaInput, View, VStack } from '@resgrid/ui';
import React, { useEffect, useMemo, useState } from 'react';
import { StyleSheet } from 'react-native';

import { TaskChoiceChips, type TaskChoiceOption } from '../components/task-choice-chips';
import { TasksAccessBanner, TasksGate } from '../components/tasks-gate';
import { TASK_PRIORITIES, taskErrorCode, taskErrorKey, taskPriorityKey } from '../lib/task-format';
import { taskRoutes } from '../routes';

/**
 * Who a new task is for: the member (default, no seat needed) or, for a seated manager, a member, group, unit, an SM3 crew or whoever
 * is on duty for any crew (the crew choices only while the rotations bind crews).
 */
type AudienceChoice = 'me' | 'person' | 'group' | 'unit' | 'crew' | 'on_duty_crew';

const AUDIENCE_KIND: Record<Exclude<AudienceChoice, 'me'>, number> = {
  person: DepartmentTaskAudienceKind.Person,
  group: DepartmentTaskAudienceKind.Group,
  unit: DepartmentTaskAudienceKind.Unit,
  crew: DepartmentTaskAudienceKind.Crew,
  on_duty_crew: DepartmentTaskAudienceKind.OnDutyCrew,
};

const AUDIENCE_CHOICES: readonly AudienceChoice[] = ['me', 'person', 'group', 'unit', 'crew', 'on_duty_crew'];

/** Choices with no target to pick: the member, and whoever is on duty for any crew ("*"). */
const needsTarget = (choice: AudienceChoice): boolean => choice !== 'me' && choice !== 'on_duty_crew';

const NONE = '';

/** Options matching every word typed (at most 30 shown; type to narrow). */
const matching = (options: readonly TaskChoiceOption[], query: string): TaskChoiceOption[] => {
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);

  return options.filter((option) => words.every((word) => option.label.toLowerCase().includes(word))).slice(0, 30);
};

function NewTaskContent() {
  const { t } = useTranslation();
  const timeZone = useDepartmentTimeZone();
  const access = useTasksStore((state) => state.access);
  const categories = useTasksStore((state) => state.categories);
  const canManageRight = securityStore((state) => state.rights?.CanManageTasks === true);
  const personnel = usePersonnelStore((state) => state.personnel);
  const groups = usePersonnelStore((state) => state.groups);
  const units = useUnitsStore((state) => state.units);
  const crews = useTasksStore((state) => state.crews);
  // One request id per form: a double tap or a resubmit after a lost answer is the same task on the server.
  const [requestId, setRequestId] = useState(() => generateDataId());
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [categoryId, setCategoryId] = useState(NONE);
  const [priority, setPriority] = useState(NONE);
  const [due, setDue] = useState('');
  const [audience, setAudience] = useState<AudienceChoice>('me');
  const [audienceId, setAudienceId] = useState(NONE);
  const [query, setQuery] = useState('');
  const [busy, setBusy] = useState(false);
  const [errorCode, setErrorCode] = useState<string | null>(null);

  // Assigning to anyone else needs Manage tasks with a seat (the access answer when read, else the rights).
  const canAssignOthers = access ? access.CanManage : canManageRight;
  const canWrite = access ? access.Writable && !access.ReadOnly : true;

  useEffect(() => {
    const store = useTasksStore.getState();

    if (store.categories.length === 0) void store.fetchCategories();
  }, []);

  useEffect(() => {
    if (!canAssignOthers) return;

    if (usePersonnelStore.getState().personnel.length === 0) void usePersonnelStore.getState().fetchPersonnel();

    if (usePersonnelStore.getState().groups.length === 0) void usePersonnelStore.getState().fetchGroups();

    if (useUnitsStore.getState().units.length === 0) void useUnitsStore.getState().fetchUnits();

    void useTasksStore.getState().fetchCrews();
  }, [canAssignOthers]);

  const categoryOptions: TaskChoiceOption[] = useMemo(
    () => [{ value: NONE, label: t('tasks.no_category') }, ...categories.filter((category) => !category.IsArchived).map((category) => ({ value: category.Id, label: category.Name }))],
    [categories, t]
  );

  const priorityOptions: TaskChoiceOption[] = useMemo(() => [{ value: NONE, label: t('tasks.priority_default') }, ...TASK_PRIORITIES.map((value) => ({ value: String(value), label: t(taskPriorityKey(value)) }))], [t]);

  const audienceOptions: TaskChoiceOption[] = useMemo(
    () => [
      { value: 'me', label: t('tasks.audience.me') },
      { value: 'person', label: t('tasks.audience.person') },
      { value: 'group', label: t('tasks.audience.group') },
      { value: 'unit', label: t('tasks.audience.unit') },
      ...(crews.length > 0
        ? [
            { value: 'crew', label: t('tasks.audience.crew') },
            { value: 'on_duty_crew', label: t('tasks.audience.on_duty_crew') },
          ]
        : []),
    ],
    [crews.length, t]
  );

  const targets: TaskChoiceOption[] = useMemo(() => {
    if (audience === 'person') return personnel.map((person) => ({ value: person.UserId, label: personnelFullName(person) || person.UserId }));

    if (audience === 'group') return groups.map((group) => ({ value: String(group.GroupId), label: group.Name }));

    if (audience === 'unit') return units.map((unit) => ({ value: String(unit.UnitId), label: unit.Name }));

    if (audience === 'crew') return crews.map((crew) => ({ value: crew.Crew, label: t(crew.OnDutyNow ? 'tasks.audience.crew_on_duty' : 'tasks.audience.crew_named', { crew: crew.Crew }) }));

    return [];
  }, [audience, personnel, groups, units, crews, t]);

  const shownTargets = useMemo(() => matching(targets, query), [targets, query]);

  const missingTarget = needsTarget(audience) && audienceId === NONE;
  const dueInstant = due ? parseApiUtcDate(due) : null;

  const unsaved = useUnsavedChanges(title.trim() !== '' || description.trim() !== '');

  const submit = async () => {
    if (!title.trim() || missingTarget || busy) return;
    setBusy(true);
    setErrorCode(null);

    try {
      const result = await useTasksStore.getState().createTask(
        {
          Title: title.trim(),
          Description: description.trim() || null,
          CategoryId: categoryId || null,
          Priority: priority ? Number(priority) : null,
          DueOn: dueInstant ? dueInstant.toISOString() : null,
          AudienceKind: audience === 'me' ? DepartmentTaskAudienceKind.Person : AUDIENCE_KIND[audience],
          AudienceId: audience === 'me' ? null : audience === 'on_duty_crew' ? DEPARTMENT_TASK_ANY_CREW : audienceId,
        },
        { requestId }
      );

      if (result.outcome === 'rejected') {
        setErrorCode(taskErrorCode(useTasksStore.getState().actionError));
        // A refused create was not stored: correcting it and sending again is a new request.
        setRequestId(generateDataId());

        return;
      }

      showToast(result.outcome === 'sent' ? 'success' : 'info', t(result.outcome === 'sent' ? 'tasks.created' : 'tasks.create_queued'));
      unsaved.release();
      goBackOr(taskRoutes.list());
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={styles.fill} className="bg-background-0" testID="new-task-screen">
      {unsaved.dialog}
      <ScreenHeader title={t('tasks.new')} onBack={() => goBackOr(taskRoutes.list())} testID="new-task-header" />
      <TasksAccessBanner />
      <KeyboardAwareScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <VStack space="md">
          {errorCode ? (
            <Text accessibilityRole="alert" className="text-error-600" testID="new-task-error">
              {t(taskErrorKey(errorCode))}
            </Text>
          ) : null}

          <VStack space="xs">
            <Text className="font-semibold text-typography-900">{t('tasks.title_label')}</Text>
            <Input className="min-h-[44px]">
              <InputField value={title} onChangeText={setTitle} placeholder={t('tasks.title_hint')} accessibilityLabel={t('tasks.title_label')} maxLength={200} testID="new-task-title" />
            </Input>
          </VStack>

          <VStack space="xs">
            <Text className="font-semibold text-typography-900">{t('tasks.description')}</Text>
            <Textarea>
              <TextareaInput value={description} onChangeText={setDescription} placeholder={t('tasks.description_hint')} accessibilityLabel={t('tasks.description')} maxLength={8000} testID="new-task-description" />
            </Textarea>
          </VStack>

          {categories.length > 0 ? (
            <VStack space="xs">
              <Text className="font-semibold text-typography-900">{t('tasks.category')}</Text>
              <TaskChoiceChips options={categoryOptions} value={categoryId} onChange={setCategoryId} accessibilityLabel={t('tasks.category')} testID="new-task-category" />
            </VStack>
          ) : null}

          <VStack space="xs">
            <Text className="font-semibold text-typography-900">{t('tasks.priority_label')}</Text>
            <TaskChoiceChips options={priorityOptions} value={priority} onChange={setPriority} accessibilityLabel={t('tasks.priority_label')} testID="new-task-priority" />
          </VStack>

          <DateTimeField mode="datetime" label={t('tasks.due_label')} value={due} onChange={setDue} timeZone={timeZone} testID="new-task-due" />

          <VStack space="xs" testID="new-task-audience">
            <Text className="font-semibold text-typography-900">{t('tasks.for_label')}</Text>
            {canAssignOthers ? (
              <>
                <TaskChoiceChips
                  options={audienceOptions}
                  value={audience}
                  onChange={(value) => {
                    setAudience(AUDIENCE_CHOICES.find((choice) => choice === value) ?? 'me');
                    setAudienceId(NONE);
                    setQuery('');
                  }}
                  accessibilityLabel={t('tasks.for_label')}
                  testID="new-task-audience-kind"
                />
                {audience === 'on_duty_crew' ? (
                  <Text className="text-typography-600" testID="new-task-on-duty-crew-help">
                    {t('tasks.audience.on_duty_crew_help')}
                  </Text>
                ) : null}
                {!needsTarget(audience) ? null : (
                  <VStack space="xs">
                    <SearchInput className="min-h-[44px]" value={query} onChangeText={setQuery} placeholder={t('tasks.audience.search')} testID="new-task-audience-search" />
                    {shownTargets.length === 0 ? <Text className="text-typography-500">{t('tasks.audience.none')}</Text> : null}
                    <TaskChoiceChips options={shownTargets} value={audienceId} onChange={setAudienceId} accessibilityLabel={t(`tasks.audience.${audience}`)} testID="new-task-audience-target" />
                  </VStack>
                )}
              </>
            ) : (
              <Text className="text-typography-600" testID="new-task-for-me">
                {t('tasks.audience.self_only')}
              </Text>
            )}
          </VStack>

          <Button className="min-h-[44px]" onPress={() => void submit()} isDisabled={busy || !canWrite || !title.trim() || missingTarget} accessibilityLabel={t('tasks.create')} testID="new-task-submit">
            {busy ? <ButtonSpinner /> : null}
            <ButtonText>{t('tasks.create')}</ButtonText>
          </Button>
        </VStack>
      </KeyboardAwareScrollView>
    </View>
  );
}

/**
 * New task (Workforce Pro, Responder): title, description (private text), category, priority, due date in the department's
 * time and who it is for — the member by default; a member, group, unit, crew or the on-duty crew only for a seated manager
 * (Manage tasks; the crew choices while the rotations bind crews). Sent through the outbox with one RequestId per form, so it
 * saves offline and a resend is stored once.
 */
export default function NewTaskScreen() {
  return (
    <TasksGate>
      <NewTaskContent />
    </TasksGate>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  content: { padding: 16, paddingBottom: 48 },
});
