import { getMessages, redirect } from '@/i18n/server';
import BarChart from '@/components/charts/BarChart';
import UserAvatar from '@/components/scoreboard/UserAvatar';
import { AuthNeiSessionUnavailableError, getApiAccessToken } from '@/lib/server-auth';
import { apiRequest } from '@/services/apiClient';
import { getServerSession } from '@/services/getServerSession';
import { AdminExamsStats } from '@/types/AdminExamsStats';

import swal from 'sweetalert';

const AdminPage: React.FC = async () => {
  const t = await getMessages();

  const session = await getServerSession();
  let accessToken: string | null = null;
  if (session !== null) {
    try {
      accessToken = await getApiAccessToken();
    } catch (error) {
      if (!(error instanceof AuthNeiSessionUnavailableError)) throw error;
    }
  }

  if (session === null || !accessToken) {
    swal({
      title: t('copy.access_denied'),
      text: t('copy.an_error_occurred'),
      icon: 'error'
    });
    return redirect('/');
  }

  const data = await apiRequest<AdminExamsStats>('admin/exams', {
    authenticated: true,
    accessToken
  });

  return (
    <div className="w-full h-full flex flex-col items-center justify-center">
      <UserAvatar avatar={session.user.avatar} />
      <p className="text-xl font-semibold text-center px-4">
        {t('copy.welcome_2')} <span className="font-bold text-primary">{session.user.name}</span>!
      </p>

      <div className="flex flex-col gap-4 mt-8 size-full">
        <h2 className="text-3xl font-semibold text-center">{t('copy.activity')}</h2>

        <div className="flex flex-row gap-x-2 gap-y-6 flex-wrap items-center justify-center size-full">
          <div className="py-4 px-1 md:p-2 bg-gray-100 dark:bg-secondary-dark rounded-md size-3/4">
            <BarChart
              title={t('copy.exams_completed_per_day')}
              labels={data?.exams_per_day.map((item) => item.date) || []}
              data={data?.exams_per_day.map((item) => item.count) || []}
            />
          </div>
          <div className="py-4 px-1 md:p-2 bg-gray-100 dark:bg-secondary-dark rounded-md size-3/4">
            <BarChart
              title={t('copy.exams_by_mode')}
              labels={data?.exams_per_mode.map((item) => item.mode) || []}
              data={data?.exams_per_mode.map((item) => item.count) || []}
            />
          </div>
          <div className="py-4 px-1 md:p-2 bg-gray-100 dark:bg-secondary-dark rounded-md size-3/4">
            <BarChart
              title={t('copy.exams_by_subject')}
              labels={data?.exams_per_subject.map((item) => item.name) || []}
              data={data?.exams_per_subject.map((item) => item.count) || []}
            />
          </div>
        </div>
      </div>
    </div>
  );
};

export default AdminPage;
