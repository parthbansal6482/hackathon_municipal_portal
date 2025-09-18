const { PrismaClient } = require('@prisma/client');
const bcrypt = require('bcryptjs');

const prisma = new PrismaClient();

async function main() {
  console.log('🌱 Starting database seeding...');

  // Create system settings
  const settings = [
    {
      key: 'app_name',
      value: 'Municipal Portal',
      description: 'Application name',
      isPublic: true,
    },
    {
      key: 'max_file_size',
      value: '10485760',
      description: 'Maximum file upload size in bytes (10MB)',
      isPublic: false,
    },
    {
      key: 'allowed_file_types',
      value: 'jpeg,jpg,png,gif,pdf,doc,docx,txt,zip,rar',
      description: 'Allowed file types for uploads',
      isPublic: false,
    },
    {
      key: 'default_report_priority',
      value: 'MEDIUM',
      description: 'Default priority for new reports',
      isPublic: false,
    },
    {
      key: 'auto_assign_reports',
      value: 'true',
      description: 'Automatically assign reports to available staff',
      isPublic: false,
    },
  ];

  for (const setting of settings) {
    await prisma.systemSettings.upsert({
      where: { key: setting.key },
      update: {},
      create: setting,
    });
  }

  console.log('✅ System settings created');

  // Create departments
  const departments = [
    'Public Works',
    'Environmental Services',
    'Transportation',
    'Housing & Community Development',
    'Health & Safety',
    'Utilities',
    'Parks & Recreation',
    'Planning & Development',
  ];

  // Create admin user
  const adminPassword = await bcrypt.hash('admin123!', 12);
  const admin = await prisma.user.upsert({
    where: { email: 'admin@municipal-portal.gov' },
    update: {},
    create: {
      email: 'admin@municipal-portal.gov',
      firstName: 'System',
      lastName: 'Administrator',
      password: adminPassword,
      role: 'ADMIN',
      status: 'ACTIVE',
      department: 'IT',
      emailVerified: true,
    },
  });

  console.log('✅ Admin user created:', admin.email);

  // Create manager users for each department
  const managers = [];
  for (const department of departments) {
    const managerEmail = `manager.${department.toLowerCase().replace(/\s+/g, '.')}@municipal-portal.gov`;
    const managerPassword = await bcrypt.hash('manager123!', 12);
    
    const manager = await prisma.user.upsert({
      where: { email: managerEmail },
      update: {},
      create: {
        email: managerEmail,
        firstName: `${department}`,
        lastName: 'Manager',
        password: managerPassword,
        role: 'MANAGER',
        status: 'ACTIVE',
        department: department,
        emailVerified: true,
      },
    });

    managers.push(manager);
  }

  console.log('✅ Manager users created');

  // Create sample staff users
  const staffUsers = [];
  for (let i = 1; i <= 20; i++) {
    const department = departments[Math.floor(Math.random() * departments.length)];
    const staffEmail = `staff${i}@municipal-portal.gov`;
    const staffPassword = await bcrypt.hash('staff123!', 12);
    
    const staff = await prisma.user.upsert({
      where: { email: staffEmail },
      update: {},
      create: {
        email: staffEmail,
        firstName: `Staff`,
        lastName: `${i}`,
        password: staffPassword,
        role: 'STAFF',
        status: 'ACTIVE',
        department: department,
        emailVerified: true,
      },
    });

    staffUsers.push(staff);
  }

  console.log('✅ Staff users created');

  // Create sample reports
  const reportCategories = ['INFRASTRUCTURE', 'ENVIRONMENT', 'SAFETY', 'TRANSPORTATION', 'HOUSING', 'UTILITIES', 'HEALTH', 'EDUCATION', 'OTHER'];
  const reportPriorities = ['LOW', 'MEDIUM', 'HIGH', 'URGENT'];
  const reportStatuses = ['SUBMITTED', 'UNDER_REVIEW', 'IN_PROGRESS', 'RESOLVED', 'CLOSED'];

  const sampleReports = [
    {
      title: 'Pothole on Main Street',
      description: 'Large pothole causing traffic issues and vehicle damage on Main Street between 5th and 6th Avenue.',
      category: 'INFRASTRUCTURE',
      priority: 'HIGH',
      location: 'Main Street, Downtown',
      latitude: 40.7128,
      longitude: -74.0060,
    },
    {
      title: 'Broken Streetlight',
      description: 'Streetlight at the intersection of Oak and Pine is not working, creating safety concerns for pedestrians.',
      category: 'INFRASTRUCTURE',
      priority: 'MEDIUM',
      location: 'Oak Street & Pine Avenue',
      latitude: 40.7589,
      longitude: -73.9851,
    },
    {
      title: 'Illegal Dumping',
      description: 'Large amount of construction debris and household items dumped illegally in Riverside Park.',
      category: 'ENVIRONMENT',
      priority: 'MEDIUM',
      location: 'Riverside Park',
      latitude: 40.7831,
      longitude: -73.9712,
    },
    {
      title: 'Traffic Signal Malfunction',
      description: 'Traffic signal at Broadway and 42nd Street is stuck on red, causing major traffic congestion.',
      category: 'TRANSPORTATION',
      priority: 'URGENT',
      location: 'Broadway & 42nd Street',
      latitude: 40.7505,
      longitude: -73.9934,
    },
    {
      title: 'Water Main Leak',
      description: 'Water main leak on Elm Street causing water damage to nearby properties and sidewalk flooding.',
      category: 'UTILITIES',
      priority: 'HIGH',
      location: 'Elm Street, Residential District',
      latitude: 40.7282,
      longitude: -73.7949,
    },
  ];

  const createdReports = [];
  for (const reportData of sampleReports) {
    const assignedTo = staffUsers[Math.floor(Math.random() * staffUsers.length)];
    
    const report = await prisma.report.create({
      data: {
        ...reportData,
        status: reportStatuses[Math.floor(Math.random() * reportStatuses.length)],
        createdById: admin.id,
        assignedToId: assignedTo.id,
        tags: ['sample', 'demo'],
        submittedAt: new Date(Date.now() - Math.random() * 30 * 24 * 60 * 60 * 1000), // Random date within last 30 days
      },
    });

    createdReports.push(report);
  }

  console.log('✅ Sample reports created');

  // Create sample tasks for reports
  for (const report of createdReports) {
    const taskCount = Math.floor(Math.random() * 3) + 1; // 1-3 tasks per report
    
    for (let i = 0; i < taskCount; i++) {
      const assignedTo = staffUsers[Math.floor(Math.random() * staffUsers.length)];
      const dueDate = new Date(Date.now() + Math.random() * 14 * 24 * 60 * 60 * 1000); // Due within 14 days
      
      await prisma.task.create({
        data: {
          title: `Task ${i + 1} for ${report.title}`,
          description: `Complete task ${i + 1} related to ${report.title}`,
          priority: reportPriorities[Math.floor(Math.random() * reportPriorities.length)],
          status: 'PENDING',
          dueDate,
          reportId: report.id,
          createdById: managers[Math.floor(Math.random() * managers.length)].id,
          assignedToId: assignedTo.id,
          estimatedHours: Math.floor(Math.random() * 8) + 1, // 1-8 hours
        },
      });
    }
  }

  console.log('✅ Sample tasks created');

  // Create sample notifications
  for (const report of createdReports.slice(0, 3)) { // Create notifications for first 3 reports
    const sender = managers[Math.floor(Math.random() * managers.length)];
    const receiver = report.assignedToId;
    
    await prisma.notification.create({
      data: {
        type: 'REPORT_ASSIGNED',
        title: 'New Report Assigned',
        message: `You have been assigned a new report: ${report.title}`,
        senderId: sender.id,
        receiverId: receiver,
        metadata: {
          reportId: report.id,
          category: report.category,
          priority: report.priority,
        },
      },
    });
  }

  console.log('✅ Sample notifications created');

  console.log('🎉 Database seeding completed successfully!');
  console.log('\n📋 Default Login Credentials:');
  console.log('Admin: admin@municipal-portal.gov / admin123!');
  console.log('Manager: manager.public.works@municipal-portal.gov / manager123!');
  console.log('Staff: staff1@municipal-portal.gov / staff123!');
  console.log('\nNote: All passwords should be changed in production!');
}

main()
  .catch((e) => {
    console.error('❌ Seeding failed:', e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
