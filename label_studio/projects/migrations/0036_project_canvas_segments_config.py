from django.db import migrations, models
import projects.canvas_segments


class Migration(migrations.Migration):
    dependencies = [('projects', '0035_project_skeleton_3d_config')]
    operations = [
        migrations.AddField(model_name='project', name='canvas_segments_config',
            field=models.JSONField(default=projects.canvas_segments.default_canvas_segments_config,
                                   blank=True, help_text='Display-only virtual image segments')),
    ]
