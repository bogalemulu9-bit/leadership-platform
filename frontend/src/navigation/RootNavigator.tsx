import React from 'react';
import { Platform, PixelRatio, Text } from 'react-native';
import { translate, useLang } from '../i18n';
import { NavigationContainer, DefaultTheme, DarkTheme, createNavigationContainerRef } from '@react-navigation/native';
import { registerForPush, onNotificationTap } from '../services/push';
import { openLink } from '../views/NotificationsScreen';
import { OfflineBar, OutboxScreen } from '../views/OutboxScreen';
import { setScreenTop } from '../components/index';

setScreenTop(OfflineBar);
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { useAuth } from '../controllers/AuthContext';
import { useTheme } from '../theme/theme';
import { Icon, Loading, type IconName } from '../components/index';
import { LoginScreen } from '../views/auth/LoginScreen';
import { PinUnlockScreen } from '../views/auth/PinUnlockScreen';
import { ChangePasswordScreen } from '../views/auth/ChangePasswordScreen';
import { SetPinScreen } from '../views/auth/SetPinScreen';
import { TodayScreen } from '../views/TodayScreen';
import { MoreScreen } from '../views/MoreScreen';
import { SettingsScreen } from '../views/SettingsScreen';
import { NotificationsScreen } from '../views/NotificationsScreen';
import { ComingSoon } from '../views/ComingSoonScreen';
import { UsersScreen } from '../views/admin/UsersScreen';
import { UserForm } from '../views/admin/UserForm';
import { UserDetail } from '../views/admin/UserDetail';
import { StructureScreen } from '../views/admin/StructureScreen';
import { ActivityScreen } from '../views/admin/ActivityScreen';
import { BanksScreen } from '../views/platform/BanksScreen';
import { BankForm } from '../views/platform/BankForm';
import { BankDetail } from '../views/platform/BankDetail';
import { RequestsScreen } from '../views/platform/RequestsScreen';
import { OrgUsersScreen, PositionsScreen } from '../views/platform/OrgStructure';
import { TasksScreen } from '../views/tasks/TasksScreen';
import { TaskForm } from '../views/tasks/TaskForm';
import { TaskDetail } from '../views/tasks/TaskDetail';
import { CalendarScreen } from '../views/calendar/CalendarScreen';
import { AppointmentForm } from '../views/calendar/AppointmentForm';
import { AppointmentDetail } from '../views/calendar/AppointmentDetail';
import { NotesScreen } from '../views/notes/NotesScreen';
import { NoteEditor } from '../views/notes/NoteEditor';
import { DirectivesScreen } from '../views/directives/DirectivesScreen';
import { DirectiveForm } from '../views/directives/DirectiveForm';
import { DirectiveDetail } from '../views/directives/DirectiveDetail';
import { ReportsScreen } from '../views/reports/ReportsScreen';
import { ReportForm } from '../views/reports/ReportForm';
import { ContactsScreen } from '../views/contacts/ContactsScreen';
import { ContactForm } from '../views/contacts/ContactForm';
import { LettersScreen } from '../views/letters/LettersScreen';
import { LetterForm } from '../views/letters/LetterForm';
import { LetterDetail } from '../views/letters/LetterDetail';
import { LetterSettings } from '../views/letters/LetterSettings';
import { DashboardScreen } from '../views/branches/DashboardScreen';
import { BranchDetail } from '../views/branches/BranchDetail';
import { UploadScreen } from '../views/branches/UploadScreen';
import { WatchlistScreen } from '../views/branches/WatchlistScreen';
import { WatchlistForm } from '../views/branches/WatchlistForm';
import { VisitsScreen, VisitForm } from '../views/branches/VisitsScreen';
import { VisitDetail } from '../views/branches/VisitDetail';
import { FindingsScreen, FindingForm, FindingDetail } from '../views/branches/FindingsScreens';
import { CustomersScreen, CustomerForm } from '../views/branches/CustomersScreens';
import { StaffScreen, StaffPerson, StaffRecordForm } from '../views/branches/StaffScreens';
import { BranchSettings } from '../views/branches/BranchSettings';
import { ChatScreen, MessagesScreen } from '../views/comms/MessagesScreen';
import { BroadcastDetail, BroadcastScreen, BroadcastsScreen, VipForm, VipsScreen } from '../views/comms/BroadcastScreens';
import { MailCompose, MailRead, MailScreen, MailSetup } from '../views/comms/MailScreens';
import { ConnectionsScreen } from '../views/comms/ConnectionsScreen';
import { BookVisitor, GateScreen, VisitorForm, VisitorReport, VisitorsScreen } from '../views/visitors/VisitorScreens';
import { VisitorSettings } from '../views/visitors/VisitorSettings';
import { AiSetupScreen } from '../views/ai/AiSetup';
import { EmployeeDetail, EmployeesScreen, LeaveForm, LeaveInbox, PeopleHome, TeamDay, Timesheet } from '../views/people/PeopleScreens';
import { PeopleSettings } from '../views/people/PeopleSettings';
import { PerformanceHome, ScorecardScreen } from '../views/performance/PerformanceScreens';
import { PerformanceSetup } from '../views/performance/PerformanceSetup';
import { ApprovalDetail, ApprovalForm, ApprovalsScreen } from '../views/approvals/ApprovalScreens';
import { ApprovalSetup } from '../views/approvals/ApprovalSetup';
import { BudgetScreen, ExpenseForm, ExpensesScreen } from '../views/budget/BudgetScreens';
import { BudgetSetup } from '../views/budget/BudgetSetup';
import { AssetDetail, AssetForm, AssetsScreen } from '../views/assets/AssetScreens';
import { AssetSetup } from '../views/assets/AssetSetup';
import { ModuleTexts } from '../views/platform/ModuleTexts';
import { DocumentDetail, DocumentForm, DocumentsScreen } from '../views/documents/DocumentScreens';
import { DocumentSetup } from '../views/documents/DocumentSetup';
import { ComplaintDetail, ComplaintForm, ComplaintReport, ComplaintsScreen } from '../views/complaints/ComplaintScreens';
import { ComplaintSetup } from '../views/complaints/ComplaintSetup';
import { ArticleDetail, ArticleForm, KnowledgeScreen } from '../views/knowledge/KnowledgeScreens';
import { KnowledgeSetup } from '../views/knowledge/KnowledgeSetup';
import { GuidePageScreen, GuideScreen } from '../views/guide/GuideScreens';
import { GuideSetup } from '../views/guide/GuideSetup';
import { ProjectDetail, ProjectForm, ProjectsScreen } from '../views/projects/ProjectScreens';
import { AskScreen, MyAiDataScreen, TranslateScreen } from '../views/ai/AskScreen';
import { FeedbackAdminScreen, FeedbackScreen, GoLiveScreen, OnboardingScreen, UsageScreen } from '../views/pilot/PilotScreens';

const Stack = createNativeStackNavigator();
const Tabs = createBottomTabNavigator();
export const navRef = createNavigationContainerRef<any>();

type TabDef = { name: string; title: string; icon: IconName; component: React.ComponentType<any> };

const TasksOff = () => <ComingSoon icon="checkmark-done-outline" title="Tasks are switched off" body="Your bank has not switched on Tasks." />;
const CalendarOff = () => <ComingSoon icon="calendar-outline" title="Calendar is switched off" body="Your bank has not switched on Appointments." />;
const MessagesOff = () => (
  <ComingSoon icon="chatbubbles-outline" title="Messages are switched off" body="Your bank has not switched on the Communication hub." />
);
function tabsFor(role: string, modules: string[], perms: string[]): TabDef[] {
  if (role === 'super_admin')
    return [
      { name: 'Banks', title: 'Organisations', icon: 'business-outline', component: BanksScreen },
      { name: 'Requests', title: 'Requests', icon: 'mail-unread-outline', component: RequestsScreen },
      { name: 'SettingsTab', title: 'Settings', icon: 'settings-outline', component: SettingsScreen },
    ];
  if (role === 'reception')
    return [
      { name: 'Gate', title: 'Gate', icon: 'enter-outline', component: GateScreen },
      { name: 'SettingsTab', title: 'Settings', icon: 'settings-outline', component: SettingsScreen },
    ];
  if (role === 'data_uploader')
    return [
      { name: 'Upload', title: 'Upload', icon: 'cloud-upload-outline', component: UploadScreen },
      { name: 'SettingsTab', title: 'Settings', icon: 'settings-outline', component: SettingsScreen },
    ];
  if (role === 'bank_admin')
    return [
      { name: 'Users', title: 'Users', icon: 'people-outline', component: UsersScreen },
      { name: 'Structure', title: 'Structure', icon: 'git-network-outline', component: StructureScreen },
      { name: 'Activity', title: 'Activity', icon: 'time-outline', component: ActivityScreen },
      { name: 'SettingsTab', title: 'Settings', icon: 'settings-outline', component: SettingsScreen },
    ];
  return [
    { name: 'Today', title: 'Today', icon: 'sunny-outline', component: TodayScreen },
    {
      name: 'Tasks',
      title: 'Tasks',
      icon: 'checkmark-done-outline',
      component: modules.includes('tasks') && perms.includes('tasks.use') ? TasksScreen : TasksOff,
    },
    {
      name: 'Messages',
      title: 'Messages',
      icon: 'chatbubbles-outline',
      component: modules.includes('hub') || modules.includes('email') ? MessagesScreen : MessagesOff,
    },
    {
      name: 'Calendar',
      title: 'Calendar',
      icon: 'calendar-outline',
      component: modules.includes('appointments') && perms.includes('calendar.use') ? CalendarScreen : CalendarOff,
    },
    { name: 'More', title: 'More', icon: 'grid-outline', component: MoreScreen },
  ];
}

function MainTabs() {
  const t = useTheme();
  const { me } = useAuth();
  const tabs = tabsFor(me?.user.role ?? '', me?.modules ?? [], me?.permissions ?? []);
  useLang();
  return (
    <Tabs.Navigator
      screenOptions={({ route }) => ({
        headerStyle: { backgroundColor: t.c.primary },
        headerTintColor: t.c.onPrimary,
        headerTitleStyle: { fontWeight: '700' },
        tabBarActiveTintColor: t.dark ? t.c.accent : t.c.primary,
        tabBarInactiveTintColor: t.c.muted,
        tabBarStyle: {
          backgroundColor: t.c.surface,
          borderTopColor: t.c.border,
          height: Platform.OS === 'web' ? 64 : undefined,
          paddingBottom: Platform.OS === 'web' ? 8 : undefined,
        },
        tabBarLabelStyle: { fontSize: Math.round(12 * Math.min(PixelRatio.getFontScale(), 1.3)), fontWeight: '600' },
        tabBarIcon: ({ color }) => <Icon name={tabs.find((x) => x.name === route.name)!.icon} color={color} size={24} />,
      })}
    >
      {tabs.map((tab) => (
        <Tabs.Screen key={tab.name} name={tab.name} component={tab.component} options={{ title: translate(tab.title) }} />
      ))}
    </Tabs.Navigator>
  );
}

export function RootNavigator() {
  const t = useTheme();
  useLang();
  const { status, me } = useAuth();
  const navTheme = {
    ...(t.dark ? DarkTheme : DefaultTheme),
    colors: { ...(t.dark ? DarkTheme : DefaultTheme).colors, background: t.c.bg, card: t.c.surface, text: t.c.text, border: t.c.border, primary: t.c.link },
  };
  const header = {
    headerStyle: { backgroundColor: t.c.primary },
    headerTintColor: t.c.onPrimary,
    headerTitleStyle: { fontWeight: '700' as const },
    headerBackTitle: translate('Back'),
    headerTitle: ({ children, tintColor }: { children: string; tintColor?: string }) => (
      <Text numberOfLines={1} style={{ color: tintColor ?? t.c.onPrimary, fontWeight: '700', fontSize: 17 }}>
        {translate(children)}
      </Text>
    ),
  };

  // Push: register this phone once signed in; a tapped alert opens its screen (waits until the app is ready).
  const pending = React.useRef<string | null>(null);
  React.useEffect(() => {
    if (status === 'signedIn' && me && !me.user.mustChangePassword) void registerForPush();
  }, [status, me?.user.id, me?.user.mustChangePassword]);
  React.useEffect(
    () =>
      onNotificationTap((link) => {
        if (navRef.isReady() && status === 'signedIn') openLink(navRef, link);
        else pending.current = link;
      }),
    [status],
  );
  const onReady = () => {
    if (pending.current && status === 'signedIn') {
      openLink(navRef, pending.current);
      pending.current = null;
    }
  };

  if (status === 'loading') return <Loading />;

  return (
    <NavigationContainer
      ref={navRef}
      onReady={onReady}
      onStateChange={onReady}
      theme={navTheme}
      documentTitle={{ formatter: (o, r) => `${translate(String(o?.title ?? r?.name ?? ''))} · Bank Leadership` }}
    >
      <Stack.Navigator screenOptions={header}>
        {status === 'signedOut' ? (
          <Stack.Screen name="Login" component={LoginScreen} options={{ headerShown: false }} />
        ) : status === 'locked' ? (
          <Stack.Screen name="Unlock" component={PinUnlockScreen} options={{ headerShown: false }} />
        ) : me?.user.mustChangePassword ? (
          <Stack.Screen name="FirstPassword" options={{ title: 'New password', headerBackVisible: false }}>
            {() => <ChangePasswordScreen forced />}
          </Stack.Screen>
        ) : (
          <>
            <Stack.Screen name="Main" component={MainTabs} options={{ headerShown: false }} />
            <Stack.Screen name="Settings" component={SettingsScreen} />
            <Stack.Screen name="Notifications" component={NotificationsScreen} />
            <Stack.Screen name="Outbox" component={OutboxScreen} options={{ title: 'Waiting changes' }} />
            <Stack.Screen name="ChangePassword" options={{ title: 'Change password' }}>
              {({ navigation }) => <ChangePasswordScreen onDone={() => navigation.goBack()} />}
            </Stack.Screen>
            <Stack.Screen name="SetPin" options={{ title: 'PIN' }}>
              {({ navigation }) => <SetPinScreen onDone={() => navigation.goBack()} />}
            </Stack.Screen>
            <Stack.Screen
              name="UserForm"
              component={UserForm}
              options={({ route }: any) => ({ title: route.params?.user ? 'Edit user' : 'Add user', presentation: 'modal' })}
            />
            <Stack.Screen name="UserDetail" component={UserDetail} options={{ title: 'User' }} />
            <Stack.Screen name="BankForm" component={BankForm} options={{ title: 'Add organisation', presentation: 'modal' }} />
            <Stack.Screen name="BankDetail" component={BankDetail} options={{ title: 'Organisation' }} />
            <Stack.Screen name="OrgPositions" component={PositionsScreen} options={{ title: 'Positions' }} />
            <Stack.Screen name="OrgUsers" component={OrgUsersScreen} options={{ title: 'People' }} />
            <Stack.Screen
              name="TaskForm"
              component={TaskForm}
              options={({ route }: any) => ({
                title: route.params?.task ? 'Edit task' : route.params?.assign ? 'Assign a task' : 'New task',
                presentation: 'modal',
              })}
            />
            <Stack.Screen name="TaskDetail" component={TaskDetail} options={{ title: 'Task' }} />
            <Stack.Screen
              name="AppointmentForm"
              component={AppointmentForm}
              options={({ route }: any) => ({ title: route.params?.appointment ? 'Edit appointment' : 'New appointment', presentation: 'modal' })}
            />
            <Stack.Screen name="AppointmentDetail" component={AppointmentDetail} options={{ title: 'Appointment' }} />
            <Stack.Screen name="Notes" component={NotesScreen} />
            <Stack.Screen name="NoteEditor" component={NoteEditor} options={({ route }: any) => ({ title: route.params?.id ? 'Note' : 'New note' })} />
            <Stack.Screen name="Directives" component={DirectivesScreen} options={{ title: 'Directives' }} />
            <Stack.Screen
              name="DirectiveForm"
              component={DirectiveForm}
              options={({ route }: any) => ({ title: route.params?.directive ? 'Edit directive' : 'New directive', presentation: 'modal' })}
            />
            <Stack.Screen name="DirectiveDetail" component={DirectiveDetail} options={{ title: 'Directive' }} />
            <Stack.Screen name="Reports" component={ReportsScreen} options={{ title: 'Reporting calendar' }} />
            <Stack.Screen name="ReportForm" component={ReportForm} options={{ title: 'New report', presentation: 'modal' }} />
            <Stack.Screen name="Contacts" component={ContactsScreen} options={{ title: 'Contacts' }} />
            <Stack.Screen name="Letters" component={LettersScreen} options={{ title: 'Letters' }} />
            <Stack.Screen
              name="LetterForm"
              component={LetterForm}
              options={({ route }: any) => ({ title: route.params?.letter ? 'Edit letter' : 'New letter', presentation: 'modal' })}
            />
            <Stack.Screen name="LetterDetail" component={LetterDetail} options={{ title: 'Letter' }} />
            <Stack.Screen name="LetterSettings" component={LetterSettings} options={{ title: 'Letter settings' }} />
            <Stack.Screen name="Dashboard" component={DashboardScreen} options={{ title: 'Branch dashboard' }} />
            <Stack.Screen name="BranchDetail" component={BranchDetail} options={{ title: 'Branch' }} />
            <Stack.Screen name="Upload" component={UploadScreen} options={{ title: 'Weekly file' }} />
            <Stack.Screen name="Watchlist" component={WatchlistScreen} options={{ title: 'Loan watchlist' }} />
            <Stack.Screen
              name="WatchlistForm"
              component={WatchlistForm}
              options={({ route }: any) => ({ title: route.params?.item ? 'Overdue loan' : 'Add overdue loan', presentation: 'modal' })}
            />
            <Stack.Screen name="Visits" component={VisitsScreen} options={{ title: 'Branch visits' }} />
            <Stack.Screen name="VisitForm" component={VisitForm} options={{ title: 'Plan a visit', presentation: 'modal' }} />
            <Stack.Screen name="VisitDetail" component={VisitDetail} options={{ title: 'Visit' }} />
            <Stack.Screen name="Findings" component={FindingsScreen} options={{ title: 'Audit findings' }} />
            <Stack.Screen
              name="FindingForm"
              component={FindingForm}
              options={({ route }: any) => ({ title: route.params?.finding ? 'Edit finding' : 'New finding', presentation: 'modal' })}
            />
            <Stack.Screen name="FindingDetail" component={FindingDetail} options={{ title: 'Finding' }} />
            <Stack.Screen name="Customers" component={CustomersScreen} options={{ title: 'Key customers' }} />
            <Stack.Screen
              name="CustomerForm"
              component={CustomerForm}
              options={({ route }: any) => ({ title: route.params?.customer ? 'Key customer' : 'New key customer', presentation: 'modal' })}
            />
            <Stack.Screen name="Staff" component={StaffScreen} options={{ title: 'Staff (private)' }} />
            <Stack.Screen name="StaffPerson" component={StaffPerson} options={{ title: 'Staff' }} />
            <Stack.Screen
              name="StaffRecordForm"
              component={StaffRecordForm}
              options={({ route }: any) => ({ title: route.params?.record ? 'Record' : 'New record', presentation: 'modal' })}
            />
            <Stack.Screen name="BranchSettings" component={BranchSettings} options={{ title: 'Branch data' }} />
            <Stack.Screen name="Assets" component={AssetsScreen} options={{ title: 'Assets' }} />
            <Stack.Screen name="AssetForm" component={AssetForm} options={{ title: 'Asset', presentation: 'modal' }} />
            <Stack.Screen name="AssetDetail" component={AssetDetail} options={{ title: 'Asset' }} />
            <Stack.Screen name="Guide" component={GuideScreen} options={{ title: 'User guide' }} />
            <Stack.Screen name="GuidePage" component={GuidePageScreen} options={{ title: 'User guide' }} />
            <Stack.Screen name="GuideSetup" component={GuideSetup} options={{ title: 'User guide' }} />
            <Stack.Screen name="Knowledge" component={KnowledgeScreen} options={{ title: 'Knowledge base' }} />
            <Stack.Screen name="ArticleForm" component={ArticleForm} options={{ title: 'Article', presentation: 'modal' }} />
            <Stack.Screen name="ArticleDetail" component={ArticleDetail} options={{ title: 'Article' }} />
            <Stack.Screen name="KnowledgeSetup" component={KnowledgeSetup} options={{ title: 'Knowledge base' }} />
            <Stack.Screen name="Complaints" component={ComplaintsScreen} options={{ title: 'Complaints and incidents' }} />
            <Stack.Screen
              name="ComplaintForm"
              component={ComplaintForm}
              options={({ route }: any) => ({ title: route.params?.kind === 'incident' ? 'New incident' : 'New complaint', presentation: 'modal' })}
            />
            <Stack.Screen name="ComplaintDetail" component={ComplaintDetail} options={{ title: 'Case' }} />
            <Stack.Screen name="ComplaintReport" component={ComplaintReport} options={{ title: 'Complaints report' }} />
            <Stack.Screen name="ComplaintSetup" component={ComplaintSetup} options={{ title: 'Complaints and incidents' }} />
            <Stack.Screen name="Documents" component={DocumentsScreen} options={{ title: 'Document library' }} />
            <Stack.Screen name="DocumentForm" component={DocumentForm} options={{ title: 'Document', presentation: 'modal' }} />
            <Stack.Screen name="DocumentDetail" component={DocumentDetail} options={{ title: 'Document' }} />
            <Stack.Screen name="DocumentSetup" component={DocumentSetup} options={{ title: 'Document library' }} />
            <Stack.Screen name="ModuleTexts" component={ModuleTexts} options={{ title: 'Module names' }} />
            <Stack.Screen name="AssetSetup" component={AssetSetup} options={{ title: 'Assets' }} />
            <Stack.Screen name="Budget" component={BudgetScreen} options={{ title: 'Budget' }} />
            <Stack.Screen name="Expenses" component={ExpensesScreen} options={{ title: 'Expenses' }} />
            <Stack.Screen name="ExpenseForm" component={ExpenseForm} options={{ title: 'New expense', presentation: 'modal' }} />
            <Stack.Screen name="BudgetSetup" component={BudgetSetup} options={{ title: 'Budget and expenses' }} />
            <Stack.Screen name="Approvals" component={ApprovalsScreen} options={{ title: 'Approvals' }} />
            <Stack.Screen name="ApprovalForm" component={ApprovalForm} options={{ title: 'New request', presentation: 'modal' }} />
            <Stack.Screen name="ApprovalDetail" component={ApprovalDetail} options={{ title: 'Request' }} />
            <Stack.Screen name="ApprovalSetup" component={ApprovalSetup} options={{ title: 'Approval types' }} />
            <Stack.Screen name="Projects" component={ProjectsScreen} options={{ title: 'Projects' }} />
            <Stack.Screen name="ProjectForm" component={ProjectForm} options={{ title: 'New project', presentation: 'modal' }} />
            <Stack.Screen name="ProjectDetail" component={ProjectDetail} options={{ title: 'Project' }} />
            <Stack.Screen name="PerformanceHome" component={PerformanceHome} options={{ title: 'Performance' }} />
            <Stack.Screen name="Scorecard" component={ScorecardScreen} options={{ title: 'Scorecard' }} />
            <Stack.Screen name="PerformanceSetup" component={PerformanceSetup} options={{ title: 'KPIs and evaluation' }} />
            <Stack.Screen name="PeopleHome" component={PeopleHome} options={{ title: 'Leave and attendance' }} />
            <Stack.Screen name="LeaveForm" component={LeaveForm} options={{ title: 'Ask for leave', presentation: 'modal' }} />
            <Stack.Screen name="LeaveInbox" component={LeaveInbox} options={{ title: 'Leave to approve' }} />
            <Stack.Screen name="TeamDay" component={TeamDay} options={{ title: 'Attendance' }} />
            <Stack.Screen name="Timesheet" component={Timesheet} options={{ title: 'Monthly timesheet' }} />
            <Stack.Screen name="Employees" component={EmployeesScreen} options={{ title: 'Employees' }} />
            <Stack.Screen name="EmployeeDetail" component={EmployeeDetail} options={{ title: 'Employee' }} />
            <Stack.Screen name="PeopleSettings" component={PeopleSettings} options={{ title: 'Leave and attendance settings' }} />
            <Stack.Screen name="AiSetup" component={AiSetupScreen} options={{ title: 'AI services and rules' }} />
            <Stack.Screen name="Ask" component={AskScreen} options={{ title: 'Ask AI' }} />
            <Stack.Screen name="MyAiData" component={MyAiDataScreen} options={{ title: 'What the AI may read' }} />
            <Stack.Screen name="Translate" component={TranslateScreen} options={{ title: 'Translate' }} />
            <Stack.Screen name="Visitors" component={VisitorsScreen} options={{ title: 'Visitors' }} />
            <Stack.Screen name="VisitorForm" component={VisitorForm} options={{ title: 'New visitor', presentation: 'modal' }} />
            <Stack.Screen name="BookVisitor" component={BookVisitor} options={{ title: 'Book an appointment', presentation: 'modal' }} />
            <Stack.Screen name="VisitorReport" component={VisitorReport} options={{ title: 'People served' }} />
            <Stack.Screen name="VisitorSettings" component={VisitorSettings} options={{ title: 'Visitors and reception' }} />
            <Stack.Screen name="Chat" component={ChatScreen} options={{ title: 'Group' }} />
            <Stack.Screen name="Broadcast" component={BroadcastScreen} options={{ title: 'Broadcast', presentation: 'modal' }} />
            <Stack.Screen name="Broadcasts" component={BroadcastsScreen} options={{ title: 'Sent broadcasts' }} />
            <Stack.Screen name="BroadcastDetail" component={BroadcastDetail} options={{ title: 'Broadcast' }} />
            <Stack.Screen name="Vips" component={VipsScreen} options={{ title: 'VIP list' }} />
            <Stack.Screen
              name="VipForm"
              component={VipForm}
              options={({ route }: any) => ({ title: route.params?.vip ? 'VIP' : 'Add VIP', presentation: 'modal' })}
            />
            <Stack.Screen name="Mail" component={MailScreen} options={{ title: 'Email' }} />
            <Stack.Screen name="MailRead" component={MailRead} options={{ title: 'Email' }} />
            <Stack.Screen name="MailCompose" component={MailCompose} options={{ title: 'Write email', presentation: 'modal' }} />
            <Stack.Screen name="MailSetup" component={MailSetup} options={{ title: 'Mailbox' }} />
            <Stack.Screen name="Connections" component={ConnectionsScreen} options={{ title: 'Connections' }} />
            <Stack.Screen name="GoLive" component={GoLiveScreen} options={{ title: 'Go-live checklist' }} />
            <Stack.Screen name="Onboarding" component={OnboardingScreen} options={{ title: 'Import branches and people' }} />
            <Stack.Screen name="PilotUsage" component={UsageScreen} options={{ title: 'Who uses the app' }} />
            <Stack.Screen name="Feedback" component={FeedbackScreen} options={{ title: 'Send feedback' }} />
            <Stack.Screen name="FeedbackAdmin" component={FeedbackAdminScreen} options={{ title: 'Feedback' }} />
            <Stack.Screen
              name="ContactForm"
              component={ContactForm}
              options={({ route }: any) => ({ title: route.params?.contact ? 'Edit contact' : 'New contact', presentation: 'modal' })}
            />
          </>
        )}
      </Stack.Navigator>
    </NavigationContainer>
  );
}
